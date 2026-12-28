import type { AssistResult } from '../../../src/assist/ask.ts';
import { codecFor } from '../spec/codec';
import type { FileKind } from '../api/schemas';
import { diffDocs, isDiffable, withDefinitions, type DiffItem, type DocDiff } from '../../../src/model/diff.ts';
import { sameJson } from '../../../src/model/list-pairs.ts';
import { resolvedView } from 'oak-format/engine/model/look/resolve.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { docKind } from 'oak-format/engine/model/ops.js';
import { activePage, isPagesDoc } from 'oak-format/engine/model/pages.js';
import { isBlankDiagram } from '../spec/blank';
import { isRead, pairPieces, piecesOf, type Piece } from './assist-pieces';

export interface Proposal {
  /** The document the answer produces; undefined when it could not be read. */
  next: JsonObject | undefined;
  /** What changes in the diagram on screen, piece by piece when its type stays. */
  diff: DocDiff | undefined;
  /** The diagram on screen becomes another one: it was empty, its type changes, or its values come from another place. */
  replaced?: Replaced;
  /** The pieces of the diagram on screen that change, in the types whose differences cannot be drawn. */
  pieces: readonly PageItem[];
  /** The other pages that change, and those that come or go. */
  pages: readonly PageItem[];
  /** The page to look at to see the change: the one on screen, or another one when nothing changes there. */
  page: string | undefined;
  /** The pieces of all the pages, and those of them that go away. */
  nodesBefore: number;
  nodesRemoved: number;
  /** A page loses all that it draws, and no number says it: its type changes, or its pieces cannot be counted. */
  losesWhole: boolean;
}

export interface Replaced {
  /** Undefined when there was nothing drawn. */
  from: FileKind | undefined;
  to: FileKind;
  /** The names of all the pieces of the new diagram, and those of the old one that it does not have. */
  names: readonly string[];
  gone: readonly string[];
  /** The new one draws nothing. Without names and not empty, its pieces cannot be counted. */
  isEmpty: boolean;
}

export interface PageItem extends Pick<DiffItem, 'status' | 'label' | 'aspects'> {
  /** How many pieces go away with a page, or in it. */
  lost?: number;
  /** All that the page draws is another thing from now on. */
  isReplaced?: true;
  /** Of a page. */
  id?: string;
}

interface Sheet {
  /** Undefined for a document without pages. */
  id: string | undefined;
  label: string;
  /** To know whether it changes at all; '' for a document without pages. */
  written: string;
  view: ReturnType<typeof resolvedView>;
  pieces: readonly Piece[];
  /** The engine draws nothing of it. */
  isBlank: boolean;
}

function drawnIn(view: Sheet['view']): Pick<Sheet, 'view' | 'pieces' | 'isBlank'> {
  const isBlank = !view || isBlankDiagram(view);
  return { view, isBlank, pieces: isBlank ? [] : piecesOf(view) };
}

function sheetsOf(doc: JsonObject): Sheet[] {
  if (!isPagesDoc(doc)) return [{ id: undefined, label: '', written: '', ...drawnIn(resolvedView(doc, undefined)) }];
  const pages = Array.isArray(doc.pages) ? doc.pages.filter(isObject) : [];
  return pages.flatMap((page) => {
    const { id, name } = page;
    return typeof id === 'string' ? [{ id, label: typeof name === 'string' && name !== '' ? name : id, written: JSON.stringify(page), ...drawnIn(resolvedView(doc, id)) }] : [];
  });
}

/** A document that gets its first pages, or loses them, is the first of those pages. */
const asFirstOf = (sheets: readonly Sheet[], [first]: readonly Sheet[]): Sheet[] => sheets.map((sheet) => (sheet.id === undefined && first ? { ...sheet, id: first.id, label: first.label } : sheet));

const namesOf = (pieces: readonly Piece[]): string[] => pieces.map(({ label }) => label);

/** The names of one side that the other one does not have. */
function namesWithout(pieces: readonly Piece[], others: readonly Piece[]): string[] {
  const left = new Set(namesOf(others));
  return namesOf(pieces).filter((name) => !left.has(name));
}

/** Another type, or values that come from a table from now on, or not any more: piece by piece there is nothing to compare. */
const isAnother = ({ view: was }: Sheet, { view: now }: Sheet): boolean => was !== undefined && now !== undefined && (docKind(was) !== docKind(now) || isRead(was) !== isRead(now));

interface Loss {
  pieces: number;
  isWhole: boolean;
}

function lossOf(was: Sheet, now: Sheet | undefined): Loss {
  const isCounted = was.isBlank || was.pieces.length > 0;
  if (!now || now.isBlank) return { pieces: was.pieces.length, isWhole: !isCounted };
  if (isAnother(was, now)) return { pieces: namesWithout(was.pieces, now.pieces).length, isWhole: !was.isBlank };
  return { pieces: pairPieces(was.pieces, now.pieces).removed.length, isWhole: false };
}

const newDrawing = ({ view, pieces, isBlank }: Sheet): Pick<Replaced, 'to' | 'names' | 'isEmpty'> | undefined => {
  const to = view && docKind(view);
  return to && { to, names: namesOf(pieces), isEmpty: isBlank };
};

function replacedIn(was: Sheet, now: Sheet): Replaced | undefined {
  const made = newDrawing(now);
  if (!was.view || !made || !isAnother(was, now)) return undefined;
  const from = docKind(was.view);
  if (was.isBlank && from === made.to) return undefined;
  return { ...made, from: was.isBlank ? undefined : from, gone: namesWithout(was.pieces, now.pieces) };
}

function pieceItems(was: Sheet, now: Sheet): PageItem[] {
  const { removed, kept } = pairPieces(was.pieces, now.pieces);
  const item = (status: DiffItem['status'], { label }: Piece): PageItem => ({ status, label, aspects: [] });
  return [...removed.map((piece) => item('removed', piece)), ...kept.flatMap(({ piece, status }) => (status === 'same' ? [] : [item(status, piece)]))];
}

const pageIn = (sheets: readonly Sheet[], id: string | undefined): Sheet | undefined => sheets.find((sheet) => sheet.id === id);

const isSamePage = (was: Sheet, now: Sheet): boolean => (was.written !== '' && now.written !== '' ? was.written === now.written : sameJson(was.view, now.view));

function pageItems(was: readonly Sheet[], now: readonly Sheet[], shown: string | undefined): PageItem[] {
  const itemOf = (status: DiffItem['status'], { id, label }: Sheet, { pieces, isWhole }: Loss = { pieces: 0, isWhole: false }): PageItem => ({
    status,
    label,
    aspects: [],
    ...(id === undefined ? {} : { id }),
    ...(isWhole && status === 'changed' ? { isReplaced: true } : pieces > 0 ? { lost: pieces } : {}),
  });
  const kept = now.flatMap((sheet) => {
    const before = pageIn(was, sheet.id);
    if (!before) return [itemOf('added', sheet)];
    return sheet.id !== shown && !isSamePage(before, sheet) ? [itemOf('changed', sheet, lossOf(before, sheet))] : [];
  });
  const gone = was.filter(({ id }) => !pageIn(now, id)).map((sheet) => itemOf('removed', sheet, lossOf(sheet, undefined)));
  return [...gone, ...kept];
}

/** Where a person sees the change: the page on screen, unless nothing changes in it or it goes away. */
function pageToSee(was: readonly Sheet[], now: readonly Sheet[], shown: string | undefined): string | undefined {
  const isNew = (sheet: Sheet): boolean => {
    const before = pageIn(was, sheet.id);
    return !before || !isSamePage(before, sheet);
  };
  const open = pageIn(now, shown);
  if (open && isNew(open)) return open.id;
  return (now.find(isNew) ?? open ?? now[0])?.id;
}

/** The pages of the two documents, side by side. */
function sheetsOfBoth(was: JsonObject, next: JsonObject): { sheets: Sheet[]; after: Sheet[] } {
  const [asWas, asNext] = [sheetsOf(was), sheetsOf(next)];
  return { sheets: asFirstOf(asWas, asNext), after: asFirstOf(asNext, asWas) };
}

/** What a ready answer would do to the document it was asked about. */
export function proposalOf(file: string, before: string, { text }: Pick<AssistResult, 'text'>, page: string | undefined): Proposal {
  const codec = codecFor(file);
  const was = codec.parse(before);
  const next = codec.parse(text);
  if (!was || !next) {
    const first = next && before.trim() === '' ? sheetsOf(next)[0] : undefined;
    const made = first && newDrawing(first);
    return { next, diff: undefined, ...(made ? { replaced: { ...made, from: undefined, gone: [] } } : {}), pieces: [], pages: [], page: first?.id ?? page, nodesBefore: 0, nodesRemoved: 0, losesWhole: false };
  }
  const { sheets, after } = sheetsOfBoth(was, next);
  const shown = isPagesDoc(was) ? activePage(was, page)?.id : sheets[0]?.id;
  const from = pageIn(sheets, shown);
  const to = pageIn(after, shown);
  const replaced = from && to && replacedIn(from, to);
  const losses = sheets.map((sheet) => lossOf(sheet, pageIn(after, sheet.id)));
  return {
    next,
    diff: from?.view && to?.view ? withDefinitions(diffDocs(from.view, to.view), was, next) : undefined,
    ...(replaced ? { replaced } : {}),
    pieces: from?.view && to?.view && !replaced && !isDiffable(to.view) ? pieceItems(from, to) : [],
    pages: pageItems(sheets, after, shown),
    page: isPagesDoc(next) ? pageToSee(sheets, after, shown) : undefined,
    nodesBefore: sheets.reduce((sum, { pieces }) => sum + pieces.length, 0),
    nodesRemoved: losses.reduce((sum, { pieces }) => sum + pieces, 0),
    losesWhole: losses.some(({ isWhole }) => isWhole),
  };
}

/** One page before and after a change. A side is missing when the page is new, or goes away. */
export interface PageChange {
  before: Sheet['view'];
  after: Sheet['view'];
  /** All the pages that change, this one too. */
  pages: readonly PageItem[];
}

export function pageChange(file: string, before: string, text: string, page: string | undefined): PageChange {
  const codec = codecFor(file);
  const [was, next] = [codec.parse(before), codec.parse(text)];
  if (!was || !next) return { before: was && resolvedView(was, page), after: next && resolvedView(next, page), pages: [] };
  const { sheets, after } = sheetsOfBoth(was, next);
  const at = page ?? sheets[0]?.id;
  return { before: pageIn(sheets, at)?.view, after: pageIn(after, at)?.view, pages: pageItems(sheets, after, undefined) };
}

/** True when the change deletes more than half of the diagram's pieces. */
export const removesMost = ({ nodesBefore, nodesRemoved }: Proposal): boolean => nodesRemoved * 2 > nodesBefore;

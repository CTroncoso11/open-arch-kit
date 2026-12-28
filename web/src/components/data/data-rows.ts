import { useMemo, useRef } from 'react';
import { dataRowsTexts } from '../../../../src/i18n/data-rows.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { sameJson } from '../../../../src/model/list-pairs.ts';
import { levelsOf, type DefinitionLevel } from '../../../../src/model/look/edit.ts';
import { caseDataIn } from 'oak-format/engine/model/data/case-data.js';
import { boxOfRow } from 'oak-format/engine/model/data/endpoint-names.js';
import type { DataPlace } from 'oak-format/engine/model/data/scenario-rules.js';
import { bodyUses, tableUses, type NameUse } from 'oak-format/engine/model/data/uses.js';
import { definitionsFor, definitionsIn, type DefinitionKey } from 'oak-format/engine/model/look/definitions.js';
import { lookElements } from 'oak-format/engine/model/look/elements.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { FORMAT_DATA } from 'oak-format/engine/model/look/rules.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { isPagesDoc, pagesOf, viewOf } from 'oak-format/engine/model/pages.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { joinPath, objectAt } from 'oak-format/engine/model/path.js';
import { stepsWithActions } from 'oak-format/engine/model/scene/groups.js';
import { pieceIndex, type PieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { walkActions, walkJsonActions } from 'oak-format/engine/model/scene/walk.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import type { Vocab } from '../../api/schemas';
import { useDoc, useFileDoc, useParsedDoc } from '../../store/doc';
import { useWorkspace } from '../../store/workspace';
import { casesIn } from '../canvas/player/edited-case';
import { pieceNames, type PieceNames } from '../canvas/player/targets';
import { cellText } from '../canvas/player/usePieces';
import type { Values } from '../inspector/refs';
import { useDefinitions, type StyleLevel } from '../styles/look';
import { rowId, type DataRow } from './kinds';

/* All the data of a file as rows, with where each one is used. The uses are found once for all of them. */

/** One place that names a definition: `id` tells it from the others. */
interface Use {
  id: string;
  say: () => string;
  boxes: () => readonly string[];
}

/** A diagram of the file, or its root, with what its names mean. */
interface Place extends DefinitionLevel {
  names: () => PieceNames;
  /** The boxes of the canvas between these; none in another page. */
  boxesOf: (ends: readonly Json[]) => string[];
}

type Named = Extract<DefinitionKey, 'packets' | 'bodies' | 'datasets'>;

const text = (v: Json | undefined): string => (typeof v === 'string' ? v : '');
const isText = (v: Json | undefined): v is string => typeof v === 'string';
const hasName = (owner: JsonObject, key: Named, name: string): boolean => {
  const list = owner[key];
  return isObject(list) && Object.hasOwn(list, name);
};
const upper = (said: string): string => said.charAt(0).toUpperCase() + said.slice(1);

/** The pieces with the rows of the boxes and the participants of a sequence, also in a page, which does not say the format of its file. */
export const allPieces = (doc: JsonObject): PieceIndex => pieceIndex(doc, FORMAT_DATA);

/** The row of a box that an id like `api.crear` names. */
const rowAt = (index: PieceIndex, id: string): JsonObject | undefined => {
  const piece = index.piece(id);
  return piece?.path.includes('endpoints') ? piece.element : undefined;
};
/** The box where something is: a row of a box is in its box. */
const boxAt = (index: PieceIndex, id: string): string => (rowAt(index, id) ? boxOfRow(id) : id);

/** What an endpoint is called: `GET /pedidos`. */
export const endpointName = ({ method, path, id }: JsonObject): string => `${text(method)} ${text(path)}`.trim() || text(id);

/** The connections that packets go along: what the actions send, then what the connections carry always. */
function waysIn(diagram: JsonObject, look: JsonObject): { packet: string; from: string; to: string }[] {
  const sent = stepsWithActions(diagram).flatMap(({ step }) =>
    walkJsonActions(step).flatMap(({ action: { do: kind, packet, path } }) => {
      if (kind !== 'send' || !isText(packet) || !Array.isArray(path)) return [];
      const stops = path.filter(isText);
      return stops.slice(1).map((to, i) => ({ packet, from: stops[i] ?? to, to }));
    }),
  );
  const carried = lookElements(look).flatMap(({ element: { carry, from, to } }) => (isText(carry) && isText(from) && isText(to) ? [{ packet: carry, from, to }] : []));
  return [...sent, ...carried];
}

/** The id of the element in a place of a diagram; nothing for the diagram itself. */
const idAt = (diagram: JsonObject, path: readonly (string | number)[]): Json => (path.length === 0 ? null : (objectAt(diagram, joinPath(...path))?.id ?? null));

/** Every use of the packets, the bodies and the tables, by the definition that each name means in its page. */
class Uses {
  private readonly found = new Map<string, Map<string, Use>>();
  private readonly t = dataRowsTexts();

  constructor(private readonly file: JsonObject) {}

  private key(at: string, list: Named, name: string): string {
    return JSON.stringify([list, at, name]);
  }

  private add({ at, owner, page }: Place, list: Named, name: string, use: Use): void {
    const home = hasName(owner, list, name) ? at : hasName(this.file, list, name) ? '' : undefined;
    if (home === undefined) return;
    const key = this.key(home, list, name);
    const uses = this.found.get(key) ?? new Map<string, Use>();
    this.found.set(key, uses);
    const id = JSON.stringify([page ?? '', use.id]);
    if (!uses.has(id)) uses.set(id, use);
  }

  private of(at: string, list: Named, name: string): Use[] {
    return [...(this.found.get(this.key(at, list, name))?.values() ?? [])];
  }

  /** `pageName` when it is not the page on the canvas. */
  read(place: Place, pageName: string | undefined): void {
    const { t } = this;
    const { owner, names } = place;
    const said = (words: string): string => (pageName === undefined ? words : t.inPage(pageName, words));
    const line = (from: string, to: string): Pick<Use, 'say' | 'boxes'> => ({ say: () => said(t.way(names().piece(from), names().piece(to))), boxes: () => place.boxesOf([from, to]) });

    // The root of a file with pages draws nothing.
    const ways = isPagesDoc(owner) ? [] : waysIn(owner, resolveLook(owner, definitionsFor(this.file, place.page)));
    for (const { packet, from, to } of ways) this.add(place, 'packets', packet, { id: `${from} ${to}`, ...line(from, to) });

    const { packets } = owner;
    for (const [packet, held] of isObject(packets) ? Object.entries(packets) : []) {
      if (!isObject(held) || !isText(held.body)) continue;
      this.add(place, 'bodies', held.body, { id: `packet ${packet}`, say: () => said(t.inPacket(packet)), boxes: () => this.boxes(place.at, 'packets', packet) });
    }
    for (const { owner: holder, path } of bodyUses(owner)) {
      const { from, to, body } = holder;
      if (!isText(body)) continue;
      const use = isText(from) && isText(to) ? line(from, to) : { say: () => said(t.in(endpointName(holder))), boxes: () => place.boxesOf([idAt(owner, path.slice(0, -3))]) };
      this.add(place, 'bodies', body, { id: path.join('.'), ...use });
    }
    for (const use of tableUses(owner)) {
      const table = use.owner[use.key];
      if (isText(table)) this.add(place, 'datasets', table, this.tableUse(place, use, said));
    }
  }

  private tableUse({ owner, names, boxesOf }: Place, { owner: holder, key, path }: NameUse, said: (words: string) => string): Use {
    const { t } = this;
    if (key === 'table') {
      const id = text(holder.id);
      return { id: `box ${id}`, say: () => said(t.in(names().piece(id))), boxes: () => boxesOf([id]) };
    }
    // The query of a chart is in the shape that draws it, or in the diagram when all of it is the chart.
    if (key === 'from') return { id: path.join('.'), say: () => said(t.chart), boxes: () => boxesOf([idAt(owner, path.slice(0, -2))]) };
    const words = typeof holder.do === 'string' ? t.step : t.heat;
    return { id: words, say: () => said(words), boxes: () => [] };
  }

  /** The first use in words, and how many more there are. */
  say(at: string, list: Named, name: string, none: string): string {
    const [first, ...rest] = this.of(at, list, name);
    if (!first) return none;
    return rest.length === 0 ? first.say() : this.t.more(first.say(), rest.length);
  }

  boxes(at: string, list: Named, name: string): string[] {
    return [...new Set(this.of(at, list, name).flatMap(({ boxes }) => boxes()))];
  }
}

/** The values of the cases, as rows. */
function valueRows(doc: JsonObject, names: PieceNames, index: PieceIndex): DataRow[] {
  const t = dataRowsTexts();
  const where = (place: DataPlace | undefined): string => (place === undefined ? t.nowhere : place.on === undefined ? t.travels : t.in(names.piece(place.on)));
  return casesIn(doc).flatMap((found) => {
    const { id: caseId, title } = found;
    if (!isText(caseId)) return [];
    const { data = {}, seen = {} } = caseDataIn(found);
    return Object.entries(data).map(([name, value]): DataRow => {
      const place = Object.hasOwn(seen, name) ? seen[name] : undefined;
      return {
        key: { kind: 'value', caseId, name },
        name,
        about: `${isText(title) ? title : caseId}, ${where(place)}`,
        held: cellText(value),
        boxes: place?.on === undefined ? [] : [boxAt(index, place.on)],
      };
    });
  });
}

function endpointRows(doc: JsonObject, names: PieceNames): DataRow[] {
  if (doc.type !== 'architecture') return [];
  const t = dataRowsTexts();
  return lookElements(doc).flatMap(({ role, element: { id: box, endpoints } }) =>
    role !== 'node' || !isText(box)
      ? []
      : objects(endpoints).flatMap((row): DataRow[] => {
          const { id, status } = row;
          if (!isText(id)) return [];
          const about = [...(typeof status === 'number' ? [t.answers(status)] : []), t.in(names.piece(box))].join(', ');
          return [{ key: { kind: 'endpoint', box, id }, name: endpointName(row), about: upper(about), boxes: [box] }];
        }),
  );
}

/** The names, with those of the rows of the boxes. Each one is asked for many times, and to find it reads the whole diagram. */
function remembered(names: PieceNames, index: PieceIndex): PieceNames {
  const known = new Map<string, string>();
  const piece = (id: string): string => {
    const row = rowAt(index, id);
    const name = known.get(id) ?? (row ? endpointName(row) : names.piece(id));
    known.set(id, name);
    return name;
  };
  return { ...names, piece };
}

interface NamedPieces {
  index: PieceIndex;
  names: PieceNames;
}

/** The pieces of a diagram that can say where a datum is, and what each one is called: a row of a box, as its call. */
export function namedPieces(doc: JsonObject, vocab: Vocab | undefined, values?: Values): NamedPieces {
  const index = allPieces(doc);
  return { index, names: remembered(pieceNames(doc, vocab, index, values), index) };
}

const NO_DOC: JsonObject = {};

/** Those of the diagram on the canvas. */
export function useNamedPieces(): NamedPieces {
  const doc = useParsedDoc() ?? NO_DOC;
  const vocab = useWorkspace((s) => s.vocab);
  const { values } = useDefinitions();
  return useMemo(() => namedPieces(doc, vocab, values), [doc, vocab, values]);
}

/** All the data that the page on the canvas sees: the values of its cases, the packets, the bodies, the tables and the endpoints. */
export function dataRows(file: JsonObject, page: string | undefined, doc: JsonObject | undefined, names: PieceNames): DataRow[] {
  const t = dataRowsTexts();
  const { replaced } = inspectorTexts().styles;
  const view = viewOf(file, page);
  const paged = isPagesDoc(file);
  const here = view?.kind === 'inline' ? view.path : paged ? undefined : '';
  const pageNames = new Map(pagesOf(file).map(({ id, name }) => [id, name]));
  const levels = levelsOf(file);
  const index = allPieces(doc ?? {});
  const known = remembered(names, index);

  const uses = new Uses(file);
  const inOrder = [...levels.filter(({ at }) => at === here), ...levels.filter(({ at }) => at !== here)];
  for (const level of inOrder) {
    const isHere = level.at === here;
    let own: PieceNames | undefined = isHere ? known : undefined;
    const place: Place = {
      ...level,
      names: () => {
        if (own) return own;
        const pieces = allPieces(level.owner);
        return (own = remembered(pieceNames(level.owner, undefined, pieces, definitionsFor(file, level.page).values), pieces));
      },
      boxesOf: (ends) => (isHere ? ends.flatMap((end) => (isText(end) ? [boxAt(index, end)] : [])) : []),
    };
    uses.read(place, isHere || level.page === undefined ? undefined : (pageNames.get(level.page) ?? level.page));
  }

  const shown = levels
    .filter(({ at }) => at === '' || at === here)
    .map(({ at, owner }) => {
      const level: StyleLevel = at === '' ? 'file' : 'page';
      return { at, level, defined: definitionsIn(owner) };
    });
  const own = shown.find(({ level }) => level === 'page')?.defined;
  /** What a definition is and where it is used; one of the file says so when there are pages. */
  const about = (level: StyleLevel, list: Named, name: string, start: string | undefined, said: string): string => {
    const shared = paged && level === 'file';
    const words = [...(shared ? [t.everywhere] : []), ...(start === undefined ? [] : [start]), said].join(', ');
    const written = shared || start === undefined ? upper(words) : words;
    return shared && Object.hasOwn(own?.[list] ?? {}, name) ? `${written}. ${replaced}` : written;
  };

  const packets = shown.flatMap(({ at, level, defined }) =>
    Object.entries(defined.packets ?? {}).map(([name, { label }]): DataRow => {
      const start = label === undefined || label === name ? undefined : label;
      return { key: { kind: 'packet', name, level }, name, about: about(level, 'packets', name, start, uses.say(at, 'packets', name, t.noWay)), boxes: uses.boxes(at, 'packets', name) };
    }),
  );
  const bodies = shown.flatMap(({ at, level, defined }) =>
    Object.entries(defined.bodies ?? {}).map(
      ([name, { format }]): DataRow => ({ key: { kind: 'body', name, level }, name, about: about(level, 'bodies', name, format.toUpperCase(), uses.say(at, 'bodies', name, t.unused)), boxes: uses.boxes(at, 'bodies', name) }),
    ),
  );
  const tables = shown.flatMap(({ at, level, defined }) =>
    Object.entries(defined.datasets ?? {}).map(
      ([name, { rows }]): DataRow => ({ key: { kind: 'table', name, level }, name, about: about(level, 'datasets', name, t.rows(rows.length), uses.say(at, 'datasets', name, t.noTable)), boxes: uses.boxes(at, 'datasets', name) }),
    ),
  );
  return [...(doc ? valueRows(doc, known, index) : []), ...packets, ...bodies, ...tables, ...(doc ? endpointRows(doc, known) : [])];
}

const NO_ROWS: DataRow[] = [];

/** The rows of the open file. One that did not change is the same object, so the list draws only the others again. */
export function useDataRows(): DataRow[] {
  const file = useFileDoc();
  const page = useDoc((s) => s.page);
  const doc = useParsedDoc();
  const vocab = useWorkspace((s) => s.vocab);
  const { values } = useDefinitions();
  const last = useRef<ReadonlyMap<string, DataRow>>(new Map());
  return useMemo(() => {
    if (!file) return NO_ROWS;
    const drawn = doc ?? {};
    const rows = dataRows(file, page, doc, pieceNames(drawn, vocab, allPieces(drawn), values)).map((row) => {
      const before = last.current.get(rowId(row.key));
      return before && sameJson(before, row) ? before : row;
    });
    last.current = new Map(rows.map((row) => [rowId(row.key), row]));
    return rows;
  }, [file, page, doc, vocab, values]);
}

/** The packets that some steps send, each one once and in the order in which they go. */
export const packetsSent = (steps: readonly AnimateStep[]): string[] => [
  ...new Set(steps.flatMap(({ actions }) => walkActions(actions).flatMap(({ action }) => (action.do === 'send' ? [action.packet] : [])))),
];

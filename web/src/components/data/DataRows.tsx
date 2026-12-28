import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { useDoc, useFileDoc } from '../../store/doc';
import { ROW_MAIN } from '../canvas/player/panel-parts';
import { useGoBack } from '../canvas/player/pick-hooks';
import { iconsOf } from '../packets/packet-data';
import { PacketSample } from '../packets/PacketSample';
import { sayNewName, useNewName } from '../shell/DefinitionLevels';
import { panelLevels, useDefinitions } from '../styles/look';
import { DatumEditor } from './DatumEditor';
import { rowId, type DataRow, type DatumKey } from './kinds';
import { KindIcon } from './KindIcon';
import { RowText } from './RowText';

/** How a packet looks, at the end of its row. One of all the pages does not see what only this page has. */
function RowPacket({ datum: { name, level } }: { datum: Extract<DatumKey, { name: string; level: unknown }> }) {
  const file = useFileDoc();
  const page = useDoc((s) => s.page);
  const seen = useDefinitions();
  const found = file && panelLevels(file, page).find((one) => one.level === level);
  const packet = found && definitionsIn(found.place.owner).packets?.[name];
  if (!found || !packet) return null;
  const isShared = level === 'file';
  return <PacketSample packet={packet} colors={isShared ? found.colors : seen.colors} icons={isShared ? iconsOf(found) : (seen.icons ?? iconsOf(found))} />;
}

interface RowProps {
  row: DataRow;
  isOpen: boolean;
  onEdit: (key: DatumKey | undefined) => void;
  locked: boolean;
}

/** One datum: what it is and where, and its editor in the same place when it is open. */
const Row = memo(function Row({ row: { key, name, about, held }, isOpen, onEdit, locked }: RowProps) {
  return (
    <li
      {...(isOpen ? { 'data-open-row': true } : {})}
      className={`flex min-w-0 scroll-my-1.5 flex-col rounded-[17px] bg-ink/6 ${isOpen ? '' : '[contain-intrinsic-size:auto_52px] [content-visibility:auto]'}`}
    >
      <button type="button" data-edit={rowId(key)} aria-expanded={isOpen} onClick={() => onEdit(isOpen ? undefined : key)} className={`${ROW_MAIN} group/row flex flex-none items-center gap-2.5 py-1.5 pr-3.5 pl-2.5`}>
        <KindIcon kind={key.kind} />
        <RowText name={name} about={about} />
        {held !== undefined && (
          <span title={held} className="max-w-[45%] flex-none truncate font-mono text-[13px] text-brand-dark group-hover/row:text-ink">
            {held}
          </span>
        )}
        {key.kind === 'packet' && <RowPacket datum={key} />}
      </button>
      {isOpen && (
        <div className="min-w-0 px-3.5 pt-1 pb-3.5">
          <DatumEditor datum={key} locked={locked} onKey={onEdit} onRemoved={() => onEdit(undefined)} />
        </div>
      )}
    </li>
  );
});

/** The React key of each row. The one that is open keeps its own over a new name, so what is being written in it stays. */
function useRowKeys(rows: readonly DataRow[], openId: string | undefined): (id: string) => string {
  const [last, setLast] = useState<{ id: string; key: string }>();
  if (openId !== undefined && openId !== last?.id) {
    const isRenamed = last !== undefined && !rows.some(({ key }) => rowId(key) === last.id);
    setLast({ id: openId, key: isRenamed ? last.key : openId });
  }
  return (id) => (id === last?.id ? last.key : id === last?.key ? `other ${id}` : id);
}

/** The list that a datum is in, where no other one has its name. */
function listOf(key: DatumKey): string {
  if (key.kind === 'value') return `value ${key.caseId}`;
  return key.kind === 'endpoint' ? 'endpoint' : `${key.kind} ${key.level}`;
}

/** The case or the box that a datum is in, which can get another id. */
function holderOf(key: DatumKey): string | undefined {
  if (key.kind === 'value') return key.caseId;
  return key.kind === 'endpoint' ? key.box : undefined;
}

const ofKind = (rows: readonly DataRow[], { kind }: DatumKey): DataRow[] => rows.filter(({ key }) => key.kind === kind);

/** The open row as it was seen last, to find it again by its place. */
interface Seen {
  page: string | undefined;
  id: string;
  name: string;
  at: number;
  count: number;
}

/** The same datum when its case or its box has another id: in the same place of a list that is as long as before. */
function movedTo(rows: readonly DataRow[], seen: Seen | undefined, page: string | undefined, editing: DatumKey): DataRow | undefined {
  const holder = holderOf(editing);
  if (holder === undefined || !seen || seen.page !== page || seen.id !== rowId(editing)) return undefined;
  const list = ofKind(rows, editing);
  const found = list.length === seen.count ? list[seen.at] : undefined;
  return found && found.name === seen.name && !list.some(({ key }) => holderOf(key) === holder) ? found : undefined;
}

/** The row that is open. It stays when another person gives a new name to it, to its case or to its box. */
export function useOpenRow(rows: readonly DataRow[], editing: DatumKey | undefined, edit: (key: DatumKey) => void): DataRow | undefined {
  const page = useDoc((s) => s.page);
  const list = useMemo(() => {
    const at = editing && listOf(editing);
    return at === undefined ? undefined : Object.fromEntries(rows.filter(({ key }) => listOf(key) === at).map((row) => [rowId(row.key), row]));
  }, [rows, editing]);
  const seen = useMemo(() => list && Object.fromEntries(Object.entries(list).map(([id, { about, held, boxes }]) => [id, { about, held, boxes }])), [list]);
  const id = editing && rowId(editing);
  const renamed = useNewName(editing && `${page ?? ''} ${listOf(editing)}`, id, seen);
  const last = useRef<Seen>(undefined);
  const now = renamed ?? id;
  const row = editing && ((now === undefined ? undefined : list?.[now]) ?? movedTo(rows, last.current, page, editing));
  useEffect(() => {
    if (!row || rowId(row.key) !== id) return;
    const all = ofKind(rows, row.key);
    last.current = { page, id, name: row.name, at: all.indexOf(row), count: all.length };
  }, [row, rows, page, id]);
  useEffect(() => {
    if (!row || rowId(row.key) === id) return;
    edit(row.key);
    // A datum can change its id and keep what it is called.
    if (row.name !== last.current?.name) sayNewName(row.name);
  }, [row, id, edit]);
  return row;
}

/** What goes up and down with the list in it. */
export function scrollerOf(inside: Element | null | undefined): Element | null {
  let view = inside?.parentElement ?? null;
  while (view && !/auto|scroll/.test(getComputedStyle(view).overflowY)) view = view.parentElement;
  return view;
}

/** Brings what is open into sight: all of it, or from its start when it is taller than the panel. */
function showWhole(row: Element | null | undefined): void {
  if (!row) return;
  const view = scrollerOf(row);
  const isTall = view !== null && row.getBoundingClientRect().height > view.clientHeight;
  row.scrollIntoView({ block: isTall ? 'start' : 'nearest' });
}

interface DataRowsProps {
  rows: readonly DataRow[];
  editing: DatumKey | undefined;
  onEdit: (key: DatumKey | undefined) => void;
  locked: boolean;
  label: string;
}

/** Data in a list: press one to open it in its place, one at a time. */
export function DataRows({ rows, editing, onEdit, locked, label }: DataRowsProps) {
  const list = useRef<HTMLUListElement>(null);
  const openId = editing && rowId(editing);
  const keyOf = useRowKeys(rows, openId);
  const onKeyDown = useGoBack(list, () => (openId === undefined ? undefined : { door: list.current?.querySelector<HTMLElement>('[data-open-row] > button'), close: () => onEdit(undefined) }));
  useEffect(() => {
    if (openId !== undefined) showWhole(list.current?.querySelector('[data-open-row]'));
  }, [openId]);
  return (
    <ul ref={list} aria-label={label} onKeyDown={onKeyDown} className="m-0 flex min-w-0 list-none flex-col gap-[7px] p-0 [@media(max-height:700px)]:gap-[5px]">
      {rows.map((row) => {
        const id = rowId(row.key);
        return <Row key={keyOf(id)} row={row} isOpen={id === openId} onEdit={onEdit} locked={locked} />;
      })}
    </ul>
  );
}

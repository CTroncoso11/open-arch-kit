import { useEffect, useMemo, useRef, useState } from 'react';
import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import type { CaseDatum } from 'oak-format/engine/model/data/case-data.js';
import type { DataPlace } from 'oak-format/engine/model/data/scenario-rules.js';
import type { Cell } from 'oak-format/engine/model/data/types.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { NOTE, ROW, ROW_MAIN, WIDE } from '../canvas/player/panel-parts';
import { useStepMarks } from '../canvas/player/step-marks';
import type { PieceNames } from '../canvas/player/targets';
import { useTimeline } from '../canvas/player/timeline-store';
import { cellText, inList, usePieces, type Pieces } from '../canvas/player/usePieces';
import { usePlacing } from '../data/data-presses';
import { packetsSent, useDataRows, useNamedPieces } from '../data/data-rows';
import { KindIcon } from '../data/KindIcon';
import { RowText } from '../data/RowText';
import { openData } from '../data/store';
import { Chip } from '../ui/Chip';
import { Glyph } from '../ui/Glyph';
import { freeId } from '../../spec/free-id';
import { setData } from './case-edit';
import { ValueEditor } from './ValueEditor';

interface CaseDataProps {
  id: string;
  steps: readonly AnimateStep[];
  locked: boolean;
}

const placeText = (place: DataPlace | undefined, names: PieceNames): string => {
  const t = casesPanelTexts().cases;
  return place === undefined ? t.placeNone : place.on === undefined ? t.travels : t.seenOn(names.piece(place.on));
};

/** The value and what it becomes; of many changes, only the last one. */
function Values({ datum: { value, changes } }: { datum: CaseDatum }) {
  const all = [value, ...changes.map(({ to }) => to)];
  const shown: (Cell | undefined)[] = all.length > 3 ? [value, undefined, all.at(-1) ?? null] : all;
  return (
    <span title={all.map(cellText).join(' → ')} className="flex max-w-[45%] min-w-0 flex-none items-center gap-1 font-mono text-[13px] text-brand-dark group-hover/row:text-ink">
      {shown.map((cell, i) => (
        <span key={i} className="flex min-w-0 items-center gap-1">
          {i > 0 && <Glyph name="right" className="size-3.5 flex-none" />}
          <span className="truncate">{cell === undefined ? '…' : cellText(cell)}</span>
        </span>
      ))}
    </span>
  );
}

interface OpenPressesProps extends Omit<CaseDataProps, 'locked'> {
  /** The value that is open. */
  name: string;
  pieces: Pieces;
}

/** While a value is open, a press on a box of the drawing puts it there. */
function BoxPresses({ id, name, steps, pieces: { index } }: OpenPressesProps) {
  usePlacing({ kind: 'value', caseId: id, name });
  useStepMarks(steps, index);
  return null;
}

/** What is open takes the presses, but not while they are for the steps; and what plays has no marks over it. */
function OpenPresses(props: OpenPressesProps) {
  const isStill = useTimeline((s) => s.pick === undefined && s.atMs === undefined);
  return isStill && <BoxPresses {...props} />;
}

/** The packets that the steps send: each one opens with the rest of the data of the file. */
function SentPackets({ steps }: { steps: readonly AnimateStep[] }) {
  const rows = useDataRows();
  const sent = useMemo(
    () =>
      packetsSent(steps).flatMap((packet) => {
        const own = rows.filter(({ key }) => key.kind === 'packet' && key.name === packet);
        // That of the page takes the place of the one of the file with its name.
        return own.find(({ key }) => key.kind === 'packet' && key.level === 'page') ?? own[0] ?? [];
      }),
    [rows, steps],
  );
  if (sent.length === 0) return null;
  return (
    <ul aria-label={casesPanelTexts().cases.sentPackets} className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
      {sent.map(({ key, name, about }) => (
        <li key={name} className={ROW}>
          <button type="button" onClick={() => openData(key)} className={`${ROW_MAIN} flex items-center gap-2.5 px-3 py-2`}>
            <KindIcon kind="packet" />
            <RowText name={name} about={about} />
            <Glyph name="right" className="size-4 flex-none text-muted" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Which datum is open, and where it was in the list to find it again when its name changes, also when that is undone. */
interface Open {
  name: string;
  at: number;
  count: number;
}

function openIn(data: readonly CaseDatum[], open: Open): number {
  const at = data.findIndex(({ name }) => name === open.name);
  return at < 0 && data.length === open.count ? open.at : at;
}

/** The data of a case: what each one starts at, where it is seen and when it changes. One is open at a time. */
export function CaseData({ id, steps, locked }: CaseDataProps) {
  const t = casesPanelTexts().cases;
  const pieces = usePieces();
  const { data } = pieces;
  const { names } = useNamedPieces();
  const [open, setOpen] = useState<Open>();
  const add = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const openAt = open ? openIn(data, open) : -1;
  const opened = data[openAt];
  if (open && opened && (opened.name !== open.name || openAt !== open.at || data.length !== open.count)) setOpen({ name: opened.name, at: openAt, count: data.length });

  /** What was made just now asks for its name first. */
  const [made, setMade] = useState<string>();
  useEffect(() => {
    if (made === undefined) return;
    const name = list.current?.querySelector<HTMLInputElement>('input');
    name?.focus();
    name?.select();
    setMade(undefined);
  }, [made]);
  const addOne = (): void => {
    const name = freeId(t.newData, data.map((datum) => datum.name));
    if (!setData(id, [...data.map((datum) => [datum.name, datum.value] as const), [name, 1]])) return;
    setOpen({ name, at: data.length, count: data.length + 1 });
    setMade(name);
  };

  return (
    <div role="group" aria-label={t.data} className="flex min-w-0 flex-col gap-2">
      <SentPackets steps={steps} />
      {data.length === 0 && <p className={NOTE}>{t.noData}</p>}
      {data.length > 0 && (
        <ul ref={list} className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
          {data.map((datum, i) => {
            const isOpen = !locked && i === openAt;
            const inSteps = [...new Set(datum.changes.map(({ step }) => step + 1))].map(String);
            return (
              <li key={i} className="flex min-w-0 flex-col rounded-[17px] bg-ink/6">
                <button
                  type="button"
                  disabled={locked}
                  {...(locked ? {} : { 'aria-expanded': isOpen })}
                  onClick={() => setOpen(isOpen ? undefined : { name: datum.name, at: i, count: data.length })}
                  className={`${ROW_MAIN} group/row flex items-center gap-2.5 px-3 py-2 ${isOpen ? 'flex-none' : ''}`}
                >
                  <KindIcon kind="value" />
                  <RowText name={datum.name} about={[placeText(datum.place, names), ...(inSteps.length > 0 ? [t.changesIn(inList(inSteps))] : [])].join(', ')} />
                  <Values datum={datum} />
                  {!locked && <Glyph name="chevron" className={`size-4 flex-none text-muted transition-transform duration-200 ease-grow motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`} />}
                </button>
                {isOpen && (
                  <div className="px-3.5 pb-3.5">
                    <OpenPresses id={id} steps={steps} name={datum.name} pieces={pieces} />
                    <ValueEditor
                      caseId={id}
                      name={datum.name}
                      locked={locked}
                      onKey={(key) => key.kind === 'value' && setOpen({ name: key.name, at: i, count: data.length })}
                      onRemoved={() => {
                        setOpen(undefined);
                        add.current?.focus();
                      }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!locked && (
        <Chip ref={add} glyph="add" onClick={addOne} className={WIDE}>
          {t.addData}
        </Chip>
      )}
    </div>
  );
}

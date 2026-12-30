import { useEffect, useRef, useState, type RefObject } from 'react';
import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { stepsOf } from '../../../../src/model/index.ts';
import { useLayout } from '../../store/ui';
import { editPlace, useEditedPlace, type EditedPlace } from '../canvas/player/edited-case';
import { IconChip, NOTE, ROW, ROW_MAIN, WIDE } from '../canvas/player/panel-parts';
import { playInPlace } from '../canvas/player/step-play';
import { useAnimationPanel, usePlayer } from '../canvas/player/store';
import { useReadyCases } from '../ready/store';
import { useReturnFocus } from '../styles/useReturnFocus';
import { Chip } from '../ui/Chip';
import { DropLine, MoveButtons, SortHandle } from '../ui/SortParts';
import { useSortRows } from '../ui/useSortRows';
import { addCase, casesOf, copyCase, deleteCase, moveCase, type CaseInfo } from './case-edit';
import { CaseEditor } from './CaseEditor';
import { CaseTable } from './CaseTable';
import { ReadyCases } from './ReadyCases';
import { TapEditor, TapList, placeKey } from './TapEditor';
import { useCaseResults } from './useCaseResults';

export interface TabProps {
  doc: JsonObject;
  locked: boolean;
}

function CaseList({ cases, locked }: { cases: readonly CaseInfo[]; locked: boolean }) {
  const { cases: t, drag } = casesPanelTexts();
  const [said, setSaid] = useState('');
  const sort = useSortRows<HTMLOListElement>(
    cases.map(({ id }) => id),
    cases,
    (from, to) => {
      const moved = cases[from];
      if (!moved || !moveCase(moved.id, to)) return false;
      setSaid(t.moved(moved.title, to + 1));
      return true;
    },
  );
  const [open, setOpen] = useState<string>();
  const { mobile } = useLayout();
  const watch = (id: string): void => {
    if (!mobile) return usePlayer.getState().tryOut({ caseId: id });
    // On a phone it plays in the drawing itself, and the case is there when it ends.
    editPlace({ kind: 'case', id });
    playInPlace(0);
  };
  return (
    <>
      <ol ref={sort.list} aria-label={t.list} className={`m-0 flex list-none flex-col gap-[7px] p-0 ${sort.dragging === undefined ? '' : 'select-none'}`}>
        {cases.map((item, i) => (
          <li key={item.id} className={`${ROW} flex-col ${sort.dragging === i ? 'opacity-50' : ''}`}>
            <DropLine mark={sort.markOf(i)} />
            <div className="flex min-w-0 items-center pr-1">
              {!locked && <SortHandle sort={sort} index={i} title={drag} />}
              <button type="button" aria-label={t.open(item.title)} data-place={placeKey({ kind: 'case', id: item.id })} onClick={() => editPlace({ kind: 'case', id: item.id })} className={`${ROW_MAIN} py-1.5 pr-2 ${locked ? 'pl-3.5' : 'pl-1'}`}>
                <span className="line-clamp-2 text-[14px] leading-tight font-bold break-words">{item.title}</span>
                <span className="mt-0.5 block text-[13px] leading-tight text-muted">{t.about(item.expect === undefined ? undefined : String(item.expect), item.steps)}</span>
              </button>
              {item.steps > 0 && <IconChip glyph="play" tone="quiet" label={t.play(item.title)} onClick={() => watch(item.id)} />}
              {!locked && <IconChip glyph="more" tone="quiet" label={t.more(item.title)} expanded={open === item.id} onClick={() => setOpen(open === item.id ? undefined : item.id)} />}
            </div>
            {!locked && open === item.id && (
              <div className="flex items-center justify-end gap-1 px-1 pb-1">
                <MoveButtons sort={sort} index={i} count={cases.length} up={t.up(item.title)} down={t.down(item.title)} />
                <IconChip glyph="duplicate" tone="quiet" label={t.copy(item.title)} onClick={() => copyCase(item, i)} />
                <IconChip glyph="remove" tone="quiet" label={t.remove(item.title)} onClick={() => deleteCase(item.id)} />
              </div>
            )}
          </li>
        ))}
      </ol>
      <p role="status" className="sr-only">
        {said}
      </p>
    </>
  );
}

function Results({ cases }: { cases: readonly CaseInfo[] }) {
  const { cases: t, table } = casesPanelTexts();
  const [isRun, setIsRun] = useState(false);
  const results = useCaseResults(isRun);
  const shown = useRef<HTMLDivElement>(null);
  // On a phone the table would be under the edge of the sheet.
  useEffect(() => {
    if (isRun) shown.current?.scrollIntoView({ block: 'nearest' });
  }, [isRun]);
  const noSteps = new Set(cases.filter(({ steps }) => steps === 0).map(({ id }) => id));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        <Chip glyph="check" aria-expanded={isRun} onClick={() => setIsRun(!isRun)}>
          {isRun ? t.hideResults : t.runAll}
        </Chip>
        {isRun && (
          <Chip glyph="play" disabled={noSteps.size === cases.length} onClick={() => usePlayer.getState().tryOut('all')}>
            {t.watchAll}
          </Chip>
        )}
      </div>
      {isRun && (
        <div ref={shown} className="scroll-mb-3.5">
          <CaseTable cases={cases} results={results} pending={(id) => (noSteps.has(id) ? table.noSteps : table.noAnswer)} />
        </div>
      )}
    </div>
  );
}

/** Back in the list, the row of what was open takes the keyboard, unless something else has it by now. */
function useRowFocus(place: EditedPlace | undefined): RefObject<HTMLDivElement | null> {
  const list = useRef<HTMLDivElement>(null);
  const left = useRef<EditedPlace>(undefined);
  useEffect(() => {
    const key = left.current && placeKey(left.current);
    left.current = place;
    if (place || key === undefined || document.activeElement !== document.body || !useAnimationPanel.getState().open) return;
    const rows = list.current?.querySelectorAll<HTMLElement>('[data-place]') ?? [];
    [...rows].find((row) => row.dataset.place === key)?.focus({ preventScroll: true });
  }, [place]);
  return list;
}

/** The cases of the diagram: the list, or the one that is open with its steps. */
export function CasesTab({ doc, locked }: TabProps) {
  const t = casesPanelTexts().cases;
  const place = useEditedPlace();
  const isReady = useReadyCases((s) => s.open);
  const list = useRowFocus(place);
  const readyDoor = useReturnFocus(isReady);
  const cases = casesOf(doc);
  const open = place?.kind === 'case' ? cases.find(({ id }) => id === place.id) : undefined;
  if (place?.kind === 'tap') return <TapEditor key={place.id} on={place.id} locked={locked} />;
  if (open) return <CaseEditor doc={doc} info={open} locked={locked} />;
  if (isReady && !locked) return <ReadyCases />;
  const hasSteps = stepsOf(doc).length > 0;
  return (
    <div ref={list} className="contents">
      <div className="flex flex-col gap-2.5 px-3.5">
        {cases.length === 0 && <p className={NOTE}>{t.hint}</p>}
        {cases.length > 0 && <CaseList cases={cases} locked={locked} />}
        {!locked && hasSteps && (
          <Chip glyph="duplicate" onClick={() => addCase('animation')} className="self-start">
            {t.fromAnimation}
          </Chip>
        )}
        {cases.length > 0 && <Results cases={cases} />}
      </div>
      <TapList doc={doc} />
      {!locked && (
        <div className="sticky -bottom-6 z-1 -mb-6 flex gap-2 bg-white px-3.5 pt-2.5 pb-3.5">
          <Chip on glyph="add" onClick={() => addCase('blank')} className={WIDE}>
            {t.blank}
          </Chip>
          <Chip ref={readyDoor} glyph="star" onClick={() => useReadyCases.setState({ open: true })} className={WIDE}>
            {t.ready}
          </Chip>
        </div>
      )}
    </div>
  );
}

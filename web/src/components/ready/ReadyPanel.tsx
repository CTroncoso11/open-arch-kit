import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { readyPanelTexts } from '../../../../src/i18n/ready-panel.ts';
import { drawingOf } from '../../../../src/commands/index.ts';
import { stepsOf } from '../../../../src/model/animation.ts';
import type { ReadyRoles } from '../../../../src/model/scene/ready/index.ts';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { useCanvas } from '../../store/canvas';
import { useDoc } from '../../store/doc';
import { useLayout, useUi } from '../../store/ui';
import { outlineTargets } from '../canvas/player/targets';
import { activeCanvas } from '../canvas/registry';
import type { OpenFile } from '../shell/DefinitionsPanel';
import { closeSidePanels, openSidePanel } from '../shell/side-panels';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { applyReady } from './apply';
import { READY_GROUPS, argsFor, guessedPiece, itemOf, linesText, planOf, problemOf, roleName, rolesIn, type ReadyItem, type ReadyPlan } from './pieces';
import { ReadyCards } from './ReadyCards';
import { ReadyForm } from './ReadyForm';
import { useReady } from './store';
import { usePreview, type Preview } from './usePreview';
import { fitting, namedIn, touched, useTouch } from './useTouch';

const t = readyPanelTexts();
const GROUPS = READY_GROUPS.map((value) => ({ value, label: t.group[value] }));
const NO_PIECES = { pieces: [], links: [] };
const NO_ROLES: ReadyRoles = {};
const NO_PLAN: ReadyPlan = { steps: [], lines: [] };

/** On a phone the panel covers the drawing: while `away`, its sheet is hidden and only the bar is there. */
function useAway(away: boolean): React.RefObject<HTMLDivElement | null> {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sheet = away ? panel.current?.closest('[role="dialog"]')?.parentElement : undefined;
    if (!sheet) return;
    sheet.hidden = true;
    return () => {
      sheet.hidden = false;
      panel.current?.querySelector<HTMLElement>('[data-ready][aria-pressed="true"]')?.focus();
    };
  }, [away]);
  return panel;
}

/** Outlines the boxes that the piece uses while the drawing is still. */
function useOutlined(names: readonly string[], doc: OpenFile['file'] | undefined, on: boolean): void {
  const drawn = useCanvas((s) => s.nodeBoxes);
  const key = names.join('\n');
  useEffect(() => {
    const svg = activeCanvas()?.svg();
    if (!svg || !doc || !on || key === '') return;
    const index = pieceIndex(doc);
    outlineTargets(svg, key.split('\n').flatMap((name) => namedIn(index, name) ?? []), index);
    return () => outlineTargets(svg, [], index);
  }, [key, doc, on, drawn]);
}

interface ActionsProps {
  preview: Preview;
  plan: ReadyPlan;
  locked: boolean;
  onAdd: () => void;
  children?: ReactNode;
}

function Actions({ preview, plan, locked, onAdd, children }: ActionsProps) {
  const { replay } = useReady.getState();
  const isOn = preview.state !== 'still';
  return (
    <div className="flex gap-1.5">
      {children}
      <Button className="flex-1" disabled={!plan.source} onClick={() => (isOn ? preview.stop() : replay())}>
        {preview.state === 'loading' ? t.preparing : isOn ? t.stop : t.again}
      </Button>
      <Button variant="primary" className="flex-1" disabled={locked || !plan.source} onClick={onAdd}>
        {plan.lines.length > 0 ? t.addLinks(plan.lines.length) : t.add}
      </Button>
    </div>
  );
}

/** Ready animations, scenes, chains and technical cases: choose one, see it on the drawing, and add it. */
export function ReadyPanel({ file: content, view, page, locked }: OpenFile) {
  const file = useDoc((s) => s.file);
  const boxes = useCanvas((s) => s.nodeBoxes);
  const { group, picked, roles: chosen, targets: asked, knob, order, place: wanted, asking, run } = useReady();
  const { setGroup, pick, ask } = useReady.getState();
  const { mobile } = useLayout();
  const [isAway, setAway] = useState(false);
  const doc = view && view.kind !== 'file' ? view.doc : undefined;
  const item = itemOf(picked);

  const drawing = useMemo(() => (doc ? drawingOf(doc, boxes) : NO_PIECES), [doc, boxes]);
  const roles = useMemo(() => (item ? rolesIn(drawing, item, chosen) : NO_ROLES), [drawing, item, chosen]);
  const targets = useMemo(() => {
    const index = doc && pieceIndex(doc);
    return index ? asked.filter((name) => namedIn(index, name) !== undefined) : [];
  }, [doc, asked]);
  const choice = useMemo(() => ({ roles, targets, knob, order }), [roles, targets, knob, order]);
  const plan = useMemo(() => {
    if (!item || !file) return NO_PLAN;
    const problem = problemOf(item, drawing, choice);
    if (drawing.pieces.length === 0 || (item.kind === 'motion' && problem)) return { ...NO_PLAN, ...(problem === undefined ? {} : { problem }) };
    return planOf(file, content, page, argsFor(item, choice), boxes, problem);
  }, [item, file, content, page, drawing, choice, boxes]);

  const before = doc ? stepsOf(doc).length : 0;
  const place = wanted === 'replace' && before === 0 ? 'append' : wanted;
  const preview = usePreview(plan.source, run);
  const away = mobile && isAway && item !== undefined;
  const panel = useAway(away);
  useTouch(item, doc, drawing, roles);
  useOutlined(item?.kind === 'motion' ? targets : asking === undefined ? Object.values(roles) : [], doc, item !== undefined && item.kind !== 'chain' && preview.state === 'still');
  useEffect(() => {
    if (preview.error !== undefined) useUi.getState().notify(preview.error, 'bad');
  }, [preview.error]);

  const choose = (next: ReadyItem): void => {
    if (next.kind === 'motion' && doc) {
      const selected = fitting(next, touched(doc), drawing);
      const kept = selected.length > 0 ? selected : fitting(next, targets, drawing);
      const guess = guessedPiece(drawing);
      pick(next, kept.length > 0 ? kept : guess === undefined ? [] : [guess]);
    } else pick(next);
    setAway(drawing.pieces.length > 0);
  };
  const add = (): void => {
    if (!item) return;
    preview.stop();
    if (!applyReady(item, choice, place, plan.lines.length)) return;
    useUi.getState().notify(t.added(item.name), 'info', { label: t.seeSteps, run: () => openSidePanel('animation') });
    if (mobile) closeSidePanels();
  };

  const missing = plan.lines.length > 0 && t.missing(linesText(plan.lines, drawing), plan.lines.length);
  const isTold = item?.kind === 'scene' || item?.kind === 'case';
  const told = isTold && preview.step !== undefined ? plan.steps[preview.step] : undefined;
  const touchable = item?.kind === 'motion' || item?.roles.filter(({ optional }) => !optional).length === 1;
  const about = asking !== undefined ? t.touchNow(roleName(asking)) : (plan.problem ?? told ?? (missing || (touchable ? t.touchPiece : item?.about)));
  return (
    <div ref={panel} className="flex flex-col gap-3">
      <p className="m-0 text-xs leading-[1.55] text-muted">{drawing.pieces.length === 0 ? t.noBoxes : t.hint}</p>
      <Segmented label={t.groups} value={group} options={GROUPS} onChange={(value) => setGroup(READY_GROUPS.find((id) => id === value) ?? 'motion')} />
      <ReadyCards group={group} picked={picked} onPick={choose} />
      {item && (
        <>
          <ReadyForm
            item={item}
            drawing={drawing}
            roles={roles}
            targets={targets}
            plan={plan}
            step={preview.step}
            before={before}
            place={place}
            onAsk={(role) => {
              preview.stop();
              ask(role);
              setAway(true);
            }}
          />
          <div className="sticky -bottom-6 -mx-3.5 -mb-6 flex flex-col gap-1.5 border-t border-line bg-white px-3.5 py-2.5">
            {(plan.problem ?? missing) && <p className={`m-0 text-xs leading-4 ${plan.problem ? 'text-risk' : 'text-navy'}`}>{plan.problem ?? missing}</p>}
            <Actions preview={preview} plan={plan} locked={locked} onAdd={add} />
          </div>
        </>
      )}
      {away &&
        createPortal(
          <div
            data-focus-popup
            role="region"
            aria-label={t.bar}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              ask(undefined);
              setAway(false);
            }}
            className="fixed inset-x-0 bottom-0 z-40 flex animate-rise flex-col gap-2 rounded-t-xl border-t border-line bg-white px-3 pt-2.5 pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(30,26,22,.16)]"
          >
            <p role="status" className="m-0 min-h-9 text-xs leading-[18px] text-navy">
              <b className="block">{item.name}</b>
              <span className={plan.problem && asking === undefined ? 'text-risk' : 'text-muted'}>{about}</span>
            </p>
            <Actions preview={preview} plan={plan} locked={locked} onAdd={add}>
              <Button
                autoFocus
                className="flex-1"
                onClick={() => {
                  ask(undefined);
                  setAway(false);
                }}
              >
                {t.adjust}
              </Button>
            </Actions>
          </div>,
          document.body,
        )}
    </div>
  );
}

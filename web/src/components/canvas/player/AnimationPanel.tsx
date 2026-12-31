import { useId, useMemo, useRef, type KeyboardEvent } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { casesPanelTexts } from '../../../../../src/i18n/cases-panel.ts';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import type { AnimateSpec, MotionPreset } from 'oak-format/engine/motion/types.js';
import { MOTION_PRESETS } from '../../../api/client';
import { diagramLocked, useCodec, useDoc, useParsedDoc, useView } from '../../../store/doc';
import { CasesTab } from '../../cases/CasesTab';
import { HeatTab } from '../../cases/HeatTab';
import { useOpenTrace } from '../../cases/trace-edit';
import { TracesTab } from '../../cases/TracesTab';
import { Note, Section } from '../../inspector/InspectorParts';
import { PageFileNote } from '../../shell/pages/PageFileNote';
import { PanelInfo, PanelStrip } from '../../shell/panels/PanelHeader';
import { openReady, useReadyCases } from '../../ready/store';
import { Chip } from '../../ui/Chip';
import { Checkbox } from '../../ui/Checkbox';
import { Field } from '../../ui/Field';
import { Segmented } from '../../ui/Segmented';
import { TextInput } from '../../ui/TextInput';
import { editAnimation as edit } from './edit-action';
import { casesIn, useEditedPlace } from './edited-case';
import { inSeconds, readSeconds } from './bars';
import { MOTION_HINTS, MOTION_LABELS } from './presets';
import { NOTE } from './panel-parts';
import { useStepsPlay } from './step-play';
import { animateOf } from './step-elements';
import { AddStep, StepList } from './StepList';
import { StepsHead } from './StepsHead';
import { tabFor, tabsFor, useAnimationPanel, usePlayer, type PanelTab } from './store';

const { panel: texts, actions: actionTexts } = animationTexts();

const PRESET_OPTIONS = MOTION_PRESETS.map((value) => ({ value, label: MOTION_LABELS[value] }));

/** Why the steps of the open file cannot be changed here; undefined when they can. */
function useLockReason(doc: JsonObject | undefined): string | undefined {
  const codec = useCodec();
  const locked = useDoc(diagramLocked);
  const comparing = useDoc((s) => s.comparing);
  const access = useDoc((s) => s.access);
  if (!codec.editable) return texts.imported;
  if (locked) return comparing ? panelTexts().doc.comparing : access === 'comment' ? panelTexts().doc.commentOnly : panelTexts().doc.viewOnly;
  return doc ? undefined : inspectorTexts().inspector.invalidCodeHint;
}

const KEYS: Readonly<Record<string, (at: number, count: number) => number>> = {
  ArrowRight: (at, count) => (at + 1) % count,
  ArrowLeft: (at, count) => (at + count - 1) % count,
  Home: () => 0,
  End: (_, count) => count - 1,
};

/** What the panel is about, as one control with a thumb that goes to what is chosen. */
function Tabs({ tabs, tab, id }: { tabs: readonly PanelTab[]; tab: PanelTab; id: string }) {
  const list = useRef<HTMLDivElement>(null);
  const names = casesPanelTexts().tabs;
  const { setTab } = useAnimationPanel.getState();
  const onKeyDown = (e: KeyboardEvent): void => {
    const to = tabs[KEYS[e.key]?.(tabs.indexOf(tab), tabs.length) ?? -1];
    if (to === undefined) return;
    e.preventDefault();
    setTab(to);
    list.current?.querySelector<HTMLElement>(`[data-tab="${to}"]`)?.focus();
  };
  return (
    <div className="px-3.5 pt-1 pb-2.5">
      <div ref={list} role="tablist" aria-label={names.label} onKeyDown={onKeyDown} className="relative flex rounded-[17px] bg-ink/6 p-1">
        <span
          aria-hidden
          className="absolute inset-y-1 left-1 rounded-[13px] bg-white shadow-isle transition-transform duration-200 ease-grow motion-reduce:transition-none dark:bg-ink/18"
          style={{ width: `calc((100% - 8px) / ${tabs.length})`, transform: `translateX(${tabs.indexOf(tab) * 100}%)` }}
        />
        {tabs.map((name) => (
          <button
            key={name}
            id={`${id}-${name}`}
            data-tab={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            aria-controls={id}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => setTab(name)}
            className={`relative min-h-8 min-w-0 flex-1 cursor-pointer truncate rounded-[13px] px-1 text-[13px] font-bold transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-11 pointer-coarse:text-[14px] ${tab === name ? 'text-ink' : 'text-muted hover:text-ink'}`}
          >
            {names[name]}
          </button>
        ))}
      </div>
    </div>
  );
}

const seconds = (ms: number | undefined): string => (ms === undefined ? '' : inSeconds(ms));

/** Milliseconds of a time written in seconds; null when the field is empty, undefined when it is not a time. */
function toMs(text: string): number | null | undefined {
  if (text.trim() === '') return null;
  const ms = Math.round(Number(text) * 1000);
  return ms > 0 ? ms : undefined;
}

/** How the steps of the diagram play: one after another, all at once, how long and how many times. */
function Settings({ spec, preset, totalMs }: { spec: AnimateSpec; preset: MotionPreset; totalMs: number | undefined }) {
  const setTotal = (text: string): void => {
    const durationMs = toMs(text);
    if (durationMs !== undefined) edit({ action: 'set', durationMs });
  };
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
      <Field label={texts.preset} htmlFor="f-preset">
        <Segmented
          id="f-preset"
          label={texts.preset}
          value={preset}
          implied={spec.preset === undefined}
          options={PRESET_OPTIONS}
          onChange={(value) => edit({ action: 'set', preset: MOTION_PRESETS.find((p) => p === value) ?? null })}
        />
        <span className="text-[12px] text-muted">{MOTION_HINTS[preset]}</span>
      </Field>
      <Field label={texts.total} htmlFor="f-total" half>
        <TextInput
          id="f-total"
          type="number"
          mode="blur"
          min={0.1}
          step={0.5}
          title={texts.totalHint}
          placeholder={preset !== 'pulse' && totalMs !== undefined ? readSeconds(totalMs) : 'auto'}
          value={seconds(spec.durationMs)}
          onCommit={setTotal}
          className="min-h-9 rounded-[13px]! px-3! pointer-coarse:min-h-11"
        />
      </Field>
      <div className="flex min-w-0 items-end pb-1.5">
        <Checkbox label={texts.loop} checked={spec.loop !== false} onChange={(on) => edit({ action: 'set', loop: on ? null : false })} className="text-ink" />
      </div>
    </div>
  );
}

/** The `animate` block of the diagram: its steps in order, and how it plays. */
function StepsTab({ doc, locked }: { doc: JsonObject | undefined; locked: boolean }) {
  const { steps: t } = casesPanelTexts();
  const raw = doc?.animate;
  const spec = useMemo(() => animateOf(raw), [raw]);
  const steps = spec.steps ?? [];
  const play = useStepsPlay(spec, doc?.type, (step) => usePlayer.getState().play(play.preset, step));
  const { preset, round } = play;
  return (
    <>
      <StepsHead play={play} label={islesTexts().actions.play} locked={locked} needsSteps={spec.preset === undefined} />
      <div className="flex flex-col gap-2.5 px-3.5">
        {preset === 'pulse' && steps.some((step) => step.actions?.length) && <p className={NOTE}>{actionTexts.pulse}</p>}
        {steps.length === 0 && <p className={NOTE}>{texts.empty}</p>}
        {steps.length > 0 && <StepList steps={steps} timeline={round} preset={preset} locked={locked} onPlay={play.play} />}
        {!locked && <AddStep doc={doc ?? {}} count={steps.length} />}
      </div>
      <Section id="animationSettings" title={t.settings}>
        <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
          <Settings spec={spec} preset={preset} totalMs={round?.totalMs} />
          <div className="flex flex-wrap gap-1.5">
            <Chip glyph="motion" title={texts.readyHint} onClick={() => openReady()}>
              {texts.ready}
            </Chip>
            <Chip title={texts.autoHint} onClick={() => edit({ action: 'auto' })} className="whitespace-normal! text-left">
              {texts.auto}
            </Chip>
            {raw !== undefined && (
              <Chip glyph="remove" onClick={() => edit({ action: 'clear', scope: 'all' })} className="text-risk!">
                {texts.clear}
              </Chip>
            )}
          </div>
        </fieldset>
      </Section>
    </>
  );
}

function countIn(tab: PanelTab, doc: JsonObject | undefined): string {
  const { count } = casesPanelTexts();
  switch (tab) {
    case 'steps':
      return texts.count(animateOf(doc?.animate).steps?.length ?? 0);
    case 'cases':
      return count.cases(casesIn(doc).length);
    case 'times':
      return count.traces(objects(doc?.traces).length);
    case 'heat':
      return count.heat(doc?.heat !== undefined);
  }
}

/** What moves and what is measured in the diagram on the canvas: its animation, its cases, the times of its calls and its heat map. */
export function AnimationPanel() {
  const view = useView();
  const doc = useParsedDoc();
  const reason = useLockReason(doc);
  const locked = reason !== undefined;
  const id = useId();
  const tab = useAnimationPanel((s) => tabFor(s.tab, doc?.type));
  const isFile = view?.kind === 'file';
  const place = useEditedPlace();
  const inTrace = useOpenTrace((s) => s.at !== undefined);
  const isReady = useReadyCases((s) => s.open) && !locked && !isFile;
  // What is open has the header for itself.
  const isInside = (tab === 'cases' && (place !== undefined || isReady)) || (tab === 'times' && inTrace);
  return (
    <aside aria-label={texts.title} className="flex min-h-0 min-w-0 flex-col bg-white">
      {!isInside && (
        <PanelInfo>
          <span className="truncate">{isFile ? view.page.name : countIn(tab, doc)}</span>
        </PanelInfo>
      )}
      {isFile ? (
        <div className="pt-3">
          <PageFileNote page={view.page} />
        </div>
      ) : (
        <>
          {!isInside && (
            <PanelStrip>
              <Tabs tabs={tabsFor(doc?.type)} tab={tab} id={id} />
            </PanelStrip>
          )}
          <div id={id} role="tabpanel" {...(isInside ? { 'aria-label': casesPanelTexts().tabs[tab] } : { 'aria-labelledby': `${id}-${tab}` })} className="min-h-0 flex-1 overflow-auto pt-1.5 pb-6">
            {reason && <Note>{reason}</Note>}
            {tab === 'steps' && <StepsTab doc={doc} locked={locked} />}
            {tab === 'cases' && doc && <CasesTab doc={doc} locked={locked} />}
            {tab === 'times' && doc && <TracesTab doc={doc} locked={locked} />}
            {tab === 'heat' && doc && <HeatTab doc={doc} locked={locked} />}
          </div>
        </>
      )}
    </aside>
  );
}

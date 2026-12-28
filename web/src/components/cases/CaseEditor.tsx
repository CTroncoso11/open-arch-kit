import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { verdictOf } from 'oak-format/engine/player/words.js';
import { useUi } from '../../store/ui';
import { VerdictIcon } from '../canvas/player/CaseBar';
import { editPlace, useAnimate } from '../canvas/player/edited-case';
import { BackButton, TitleField, NOTE, WIDE } from '../canvas/player/panel-parts';
import { useGoBack } from '../canvas/player/pick-hooks';
import { animateOf } from '../canvas/player/step-elements';
import { useStepsPlay } from '../canvas/player/step-play';
import { AddStep, StepList } from '../canvas/player/StepList';
import { StepsHead } from '../canvas/player/StepsHead';
import { usePlayer } from '../canvas/player/store';
import { useOpenStep, useTimeline } from '../canvas/player/timeline-store';
import { Chip } from '../ui/Chip';
import { TextInput } from '../ui/TextInput';
import { answerWith, expectOf, nameCase, type CaseInfo } from './case-edit';
import { CaseData } from './CaseData';
import { useDataTags } from './data-tags';
import { useCaseResults, type CaseAnswer } from './useCaseResults';

/** What a service answers most of the times. */
const ANSWERS = ['200', '201', '404', '500'] as const;

/** What the case must answer: the usual answers, or another one that is written. */
function ExpectEditor({ info, result, locked }: { info: CaseInfo; result: CaseAnswer | undefined; locked: boolean }) {
  const t = casesPanelTexts().cases;
  const now = info.expect === undefined ? '' : String(info.expect);
  const isUsual = ANSWERS.some((answer) => answer === now);
  const verdict = result && verdictOf({ ...info, steps: [] }, result);
  const by = locked || verdict?.isGood !== false ? undefined : result?.by;
  const said = useRef<HTMLParagraphElement>(null);
  const offer = useRef<HTMLButtonElement>(null);
  const isOffered = by !== undefined;
  // On a phone it would come up at the edge of the sheet.
  useEffect(() => {
    if (isOffered) offer.current?.scrollIntoView({ block: 'nearest' });
  }, [isOffered]);
  return (
    <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <div role="group" aria-label={t.expect} className="flex flex-wrap gap-1.5">
        {ANSWERS.map((answer) => (
          <Chip key={answer} on={answer === now} aria-pressed={answer === now} onClick={() => expectOf(info.id, answer === now ? '' : answer)} className="font-mono">
            {answer}
          </Chip>
        ))}
        <TextInput
          aria-label={t.expect}
          title={t.expectHint}
          mode="blur"
          placeholder={t.otherExpect}
          value={isUsual ? '' : now}
          onCommit={(text) => expectOf(info.id, text)}
          className="min-h-9 flex-[1_1_110px] rounded-xl! px-3! pointer-coarse:min-h-11"
        />
      </div>
      {result && (
        <p ref={said} role="status" tabIndex={-1} className={`${NOTE} flex items-start gap-1.5 focus:outline-none`}>
          {verdict && (
            <span className="pt-0.5">
              <VerdictIcon isGood={verdict.isGood} />
            </span>
          )}
          {result.answer === undefined ? t.noAnswer : `${t.answers(result.answer)}${verdict ? `. ${verdict.mark}.` : '.'}`}
        </p>
      )}
      {by && (
        <Chip ref={offer} glyph="packet" title={t.answerHint} onClick={() => answerWith(by, now) && said.current?.focus()} className={`scroll-mb-3.5 ${WIDE}`}>
          {t.answerWith(now)}
        </Chip>
      )}
    </fieldset>
  );
}

type Part = 'expect' | 'data';

/** Says how the case ended, against what it had to answer. */
function sayEnd({ expect }: CaseInfo, result: CaseAnswer | undefined): void {
  const t = casesPanelTexts().cases.ended;
  const { notify } = useUi.getState();
  const answer = result?.answer;
  if (expect === undefined) return notify(answer === undefined ? t.nothing : t.only(answer), 'info');
  if (answer === undefined) return notify(t.nothingBad(String(expect)), 'bad');
  if (result?.isAsExpected) notify(t.good(answer), 'good');
  else notify(t.bad(answer, String(expect)), 'bad');
}

/** A case with its name, what it must answer and its steps, which the step editor of the animation changes. */
export function CaseEditor({ doc, info, locked }: { doc: JsonObject; info: CaseInfo; locked: boolean }) {
  const t = casesPanelTexts().cases;
  const animate = useAnimate();
  const spec = useMemo(() => animateOf(animate), [animate]);
  const steps = spec.steps ?? [];
  const play = useStepsPlay(spec, doc.type, (from) => usePlayer.getState().tryOut({ caseId: info.id, ...(from === undefined ? {} : { from }) }));
  const result = useCaseResults(info.steps > 0, info.id).get(info.id);
  const verdict = result && verdictOf({ ...info, steps: [] }, result);
  const held = Object.keys(info.data).length;
  const openStep = useOpenStep();

  const [part, setPart] = useState<Part>();
  const doors: Record<Part, RefObject<HTMLButtonElement | null>> = { expect: useRef<HTMLButtonElement>(null), data: useRef<HTMLButtonElement>(null) };
  const door = (own: Part) => ({ ref: doors[own], on: part === own, 'aria-expanded': part === own, onClick: () => setPart(part === own ? undefined : own) });
  // The data show where they start while they are edited, and after the step that is open in the list.
  useDataTags(play.round, part === undefined ? openStep : undefined);
  const root = useRef<HTMLDivElement>(null);
  const onKeyDown = useGoBack(root, () => {
    if (part === undefined) return { close: () => (openStep === undefined ? editPlace(undefined) : useTimeline.getState().openStep(undefined)) };
    // A datum that is open closes before the list of them.
    const row = root.current?.querySelector<HTMLElement>('li > [aria-expanded="true"]');
    return row ? { door: row, close: () => row.click() } : { door: doors[part].current, close: () => setPart(undefined) };
  });
  return (
    <div className="contents" onKeyDown={onKeyDown}>
      <BackButton label={t.back} onClick={() => editPlace(undefined)} />
      <TitleField label={t.name} value={info.title} locked={locked} onCommit={(text) => nameCase(info.id, text)} />
      <StepsHead play={play} label={t.watch} locked={locked} needsSteps onEnd={() => sayEnd(info, result)} />
      <div ref={root} className="flex flex-col gap-2.5 px-3.5">
        <div className="flex flex-wrap gap-1.5">
          <Chip glyph="target" {...door('expect')} {...(info.expect === undefined ? {} : { held: String(info.expect) })}>
            {info.expect === undefined ? t.noExpect : `${t.expects} `}
            {verdict && (
              <span className={part === 'expect' ? 'rounded-full bg-white p-px' : ''}>
                <VerdictIcon isGood={verdict.isGood} />
                <span className="sr-only">{`(${verdict.mark}) `}</span>
              </span>
            )}
          </Chip>
          <Chip glyph="code" {...door('data')} {...(held === 0 ? {} : { held })}>
            {`${t.dataShort} `}
          </Chip>
        </div>
        {part === 'expect' && <ExpectEditor info={info} result={result} locked={locked} />}
        {part === 'data' && <CaseData id={info.id} steps={steps} locked={locked} />}
        {part === undefined && (
          <>
            {steps.length === 0 && <p className={NOTE}>{t.noSteps}</p>}
            {steps.length > 0 && <StepList steps={steps} timeline={play.round} preset={play.preset} locked={locked} onPlay={play.play} />}
            {!locked && <AddStep doc={doc} count={steps.length} />}
          </>
        )}
      </div>
    </div>
  );
}

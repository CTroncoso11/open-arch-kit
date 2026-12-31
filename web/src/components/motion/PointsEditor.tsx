import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import { FRAMES_MAX, MOTION_MAX_MS, MOTION_MIN_MS } from 'oak-format/engine/model/limits.js';
import type { Ease } from 'oak-format/engine/model/kinds.js';
import type { MotionFrame } from 'oak-format/engine/model/scene/data.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import type { HistoryMode } from '../../store/doc';
import { useUi } from '../../store/ui';
import { Section } from '../inspector/InspectorParts';
import { DefinitionHead, DefinitionName, UsedIn } from '../styles/DefinitionParts';
import type { StyleLevel } from '../styles/look';
import { PaintColors } from '../styles/PaintPicker';
import { Button } from '../ui/Button';
import { EasePicker } from '../ui/EasePicker';
import { Field } from '../ui/Field';
import { Glyph } from '../ui/Glyph';
import { IconButton } from '../ui/IconButton';
import { NumberSlider, typedNumber } from '../ui/NumberSlider';
import { TextInput } from '../ui/TextInput';
import { CurvePad } from './CurvePad';
import { FrameEditor } from './FrameEditor';
import { addFrame, moveFrame, removeFrame, setInFrame, stepFrame, type Frames, type Placed } from './frames';
import { FrameTrack } from './FrameTrack';
import { finalMotion } from './motions';
import { MotionSample } from './MotionSample';
import { PlayedArea } from './PlayedArea';
import { useChosenFrame } from './useChosenFrame';

const t = motionPanelTexts();

/** The slider covers what most animations last; the box next to it takes the rest. */
const SLIDE_MAX_MS = 5000;

interface PointsEditorProps {
  /** Goes before the ids of the fields. */
  id: string;
  name: string;
  durationMs: number;
  frames: Frames;
  colors: Definitions['colors'];
  /** Said in a file with pages. */
  level: StyleLevel | undefined;
  places: readonly string[];
  /** What is not said the same for an animation and for a transition. */
  texts: { back: string; name: string; track: string; notUsed: string; noRoom: (max: number) => string };
  /** What plays it when a small box cannot show all of it. */
  sample?: ((frames: Frames) => ReactNode) | undefined;
  onRename: (name: string) => void;
  onBack: () => void;
  set: (change: { durationMs?: number; frames?: MotionFrame[] }, mode?: HistoryMode) => boolean;
  /** More of its settings, after how long it lasts. */
  children?: ReactNode;
}

/** The editor of what has points in time: its name, how long it lasts, its points and what each one changes, with a sample that shows it all the time. */
export function PointsEditor({ id, name, durationMs, frames, colors, level, places, texts, sample, onRename, onBack, set, children }: PointsEditorProps) {
  /** What is dragged of the chosen point: the file changes once, at the end. */
  const [draft, setDraft] = useState<{ at: number } | { ease: Ease }>();
  const { index: chosen, lost, choose } = useChosenFrame(frames);
  const dragged = draft && 'at' in draft ? moveFrame(frames, chosen, draft.at) : undefined;
  const shown = dragged?.frames ?? (draft && 'ease' in draft ? setInFrame(frames, chosen, 'ease', draft.ease) : frames);
  const selected = dragged?.index ?? chosen;
  const frame = shown[selected];
  useEffect(() => setDraft(undefined), [lost]);

  const put = (next: Placed | undefined): void => {
    if (next && set({ frames: next.frames })) choose(next.index, next.frames);
  };
  const drag = (at: number | undefined): void => {
    if (at === undefined || at === frames[chosen]?.at) setDraft(undefined);
    else if (moveFrame(frames, chosen, at)) setDraft({ at });
  };
  const drop = (): void => {
    setDraft(undefined);
    put(dragged);
  };
  const placeAt = (text: string): void => {
    const at = typedNumber(text, 0, 100);
    if (at === undefined || at === frame?.at) return;
    const next = moveFrame(frames, chosen, at);
    if (next) put(next);
    else useUi.getState().notify(t.placeTaken(at), 'bad');
  };
  const more = addFrame(frames, chosen);
  const less = removeFrame(frames, chosen);
  const area = 'h-36 w-full [@media(max-height:680px)]:h-24';
  return (
    <PaintColors value={colors}>
      <DefinitionHead name={name} back={texts.back} level={level} onBack={onBack} />
      <PlayedArea>
        {(playing) =>
          playing && sample ? (
            <div className={area}>{sample(shown)}</div>
          ) : (
            <MotionSample motion={finalMotion({ durationMs, frames: [...shown] }, colors)} playing={playing} at={frame?.at ?? 0} label={t.sample(name)} className={area} />
          )
        }
      </PlayedArea>
      <div className="flex flex-col gap-3 px-3.5 pt-1">
        <DefinitionName id={`${id}-name`} label={texts.name} value={name} onRename={onRename} />
        <Field label={t.duration} htmlFor={`${id}-duration`}>
          <NumberSlider
            id={`${id}-duration`}
            label={t.duration}
            min={MOTION_MIN_MS}
            max={MOTION_MAX_MS}
            slideMax={SLIDE_MAX_MS}
            step={50}
            unit="ms"
            value={durationMs}
            onChange={(ms, typing) => ms !== undefined && void set({ durationMs: Math.round(ms) }, typing ? 'coalesce' : 'push')}
          />
        </Field>
      </div>
      {children}
      <Section id="motionTrack" title={texts.track}>
        <div className="flex flex-col gap-2">
          <FrameTrack key={lost} label={texts.track} frames={shown} selected={selected} onSelect={choose} onDrag={drag} onDrop={drop} onStep={(i, by) => put(stepFrame(frames, i, by))} />
          <p className="m-0 text-[11px] leading-4 text-muted">{t.trackHint}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            <IconButton label={t.before} disabled={selected === 0} onClick={() => choose(selected - 1)}>
              <Glyph name="chevron" className="size-4 rotate-90" />
            </IconButton>
            <span aria-live="polite" className="text-xs font-bold text-navy">
              {t.pointOf(selected + 1, shown.length)}
            </span>
            <IconButton label={t.after} disabled={selected === shown.length - 1} onClick={() => choose(selected + 1)}>
              <Glyph name="chevron" className="size-4 -rotate-90" />
            </IconButton>
            <span className="ml-auto flex gap-1.5">
              <Button title={frames.length < FRAMES_MAX ? t.addPointHint : texts.noRoom(FRAMES_MAX)} aria-label={t.addPoint} disabled={!more} onClick={() => put(more)}>
                <Glyph name="add" className="size-4" />
                {t.addPointShort}
              </Button>
              <IconButton label={t.removePoint} disabled={!less} onClick={() => put(less)}>
                <Glyph name="remove" className="size-4" />
              </IconButton>
            </span>
          </div>
        </div>
      </Section>
      {frame && (
        <Fragment key={lost}>
          <div className="flex flex-col gap-3 px-3.5 pt-3">
            <Field label={t.place} htmlFor={`${id}-at`}>
              <TextInput id={`${id}-at`} type="number" mode="blur" min={0} max={100} step={1} value={String(frame.at)} onCommit={placeAt} className="w-20!" />
            </Field>
            {frame.at > 0 && (
              <Field label={t.ease} htmlFor={`${id}-ease`}>
                <EasePicker
                  id={`${id}-ease`}
                  label={t.ease}
                  value={frame.ease}
                  drawing={(curve) => (
                    <CurvePad
                      curve={curve}
                      onDraft={(ease) => setDraft(ease && { ease })}
                      onChange={(next) => void set({ frames: setInFrame(frames, chosen, 'ease', next) })}
                    />
                  )}
                  onChange={(ease, typing) => void set({ frames: setInFrame(frames, chosen, 'ease', ease) }, typing ? 'coalesce' : 'push')}
                />
              </Field>
            )}
          </div>
          <Section id="motionChanges" title={t.changes}>
            <FrameEditor frames={shown} index={selected} onChange={(next, mode) => void set({ frames: next }, mode)} />
          </Section>
        </Fragment>
      )}
      <UsedIn title={t.usedIn} places={places} none={texts.notUsed} />
    </PaintColors>
  );
}

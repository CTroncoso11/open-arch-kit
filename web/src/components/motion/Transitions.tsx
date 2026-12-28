import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { EFFECT_TARGET, type TransitionDefinition } from 'oak-format/engine/model/four/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { defineTransition } from '../../store/four-commands';
import { FourStart, type FourStartProps, type OpenFour } from '../styles/FourBody';
import { useDefinitions, useLevelDefinitions, useWrittenDefinitions } from '../styles/look';
import { DrawnSample } from './DrawnSample';
import { PointsEditor } from './PointsEditor';
import { RowSample } from './RowSample';
import { needsDrawing } from './sample-doc';

const { common, transitions: texts } = fourPanelTexts();
const t = motionPanelTexts();

const FIRST: TransitionDefinition = { durationMs: 500, frames: [{ at: 0, opacity: 0 }, { at: 100, opacity: 1 }] };

/** The `transitions` of a state diagram are its connections. */
export const transitionsIn = (owner: JsonObject): Readonly<Record<string, TransitionDefinition>> => (Array.isArray(owner.transitions) ? {} : (definitionsIn(owner).transitions ?? {}));

/** One transition, with the points that the animations have. */
export function TransitionEditor({ name, value: { durationMs, frames }, level, paged, at, places, onRename, onBack }: OpenFour<TransitionDefinition>) {
  const { colors } = useLevelDefinitions(level, paged);
  const written = useWrittenDefinitions();
  return (
    <PointsEditor
      id="transition"
      {...{ name, durationMs, frames, colors, places, texts, onBack }}
      level={paged ? level.level : undefined}
      sample={
        needsDrawing({ durationMs, frames })
          ? (shown) => (
              <DrawnSample
                actions={[{ do: 'show', on: [EFFECT_TARGET], with: name }]}
                definitions={{ ...written, transitions: { ...written.transitions, [name]: { durationMs, frames: [...shown] } } }}
                playing
                label={t.sample(name)}
                className="size-full"
              />
            )
          : undefined
      }
      onRename={(to) => onRename(to, defineTransition({ action: 'rename', name, to, ...at }))}
      set={(change, mode) => defineTransition({ action: 'set', name, ...change, ...at }, mode).changed}
    />
  );
}

/** The transitions of the open file and page, inside the animation library. */
export function TransitionsStart(start: FourStartProps) {
  const { colors } = useDefinitions();
  return (
    <FourStart
      {...start}
      kind="transitions"
      texts={texts}
      listOf={transitionsIn}
      make={(name, at) => defineTransition({ action: 'set', name, ...FIRST, ...at })}
      sampleOf={(_name, transition) => <RowSample motion={transition} colors={colors} />}
      aboutOf={({ durationMs, frames }, places) => [t.length(durationMs), t.points(frames.length), common.places(places)]}
    />
  );
}

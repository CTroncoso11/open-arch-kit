import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import { BURST_FIGURES, RIPPLE_MAX, RIPPLE_MIN } from 'oak-format/engine/model/four/limits.js';
import { EFFECT_TARGET } from 'oak-format/engine/model/four/types.js';
import { BURST_MAX, BURST_MIN } from 'oak-format/engine/model/scene/rules.js';
import { usesOf } from '../../../../src/model/look/edit.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { MotionDefinition } from 'oak-format/engine/model/scene/data.js';
import { FieldControl } from '../inspector/FieldControl';
import type { FieldDef } from '../inspector/fields';
import { Section } from '../inspector/InspectorParts';
import { fieldSetter, type SetLook } from '../inspector/look-target';
import { placesOf, useLevelDefinitions, useWrittenDefinitions, type PanelLevel } from '../styles/look';
import { DrawnSample } from './DrawnSample';
import { defineMotion, setMotionFields } from './motions';
import { PointsEditor } from './PointsEditor';
import { needsDrawing } from './sample-doc';

const t = motionPanelTexts();
const four = fourPanelTexts().sparks;
const { takeOffHere } = inspectorTexts().styles;

/** What comes out of a piece while it moves. */
const SPARKS: readonly FieldDef[] = [
  { k: 'burst', label: four.burst, t: 'slider', min: BURST_MIN, max: BURST_MAX },
  { k: 'burstColor', label: four.color, t: 'paint', swatches: 'named', none: four.usualColor, needs: 'burst' },
  { k: 'burstFigure', label: four.figure, t: 'choice', options: Object.fromEntries(BURST_FIGURES.map((name) => [name, four.figures[name]])), blank: four.usualFigure, needs: 'burst' },
  { k: 'ripple', label: four.ripple, t: 'slider', min: RIPPLE_MIN, max: RIPPLE_MAX },
  { k: 'shine', label: four.shine, t: 'check' },
];

interface MotionEditorProps {
  name: string;
  motion: MotionDefinition;
  file: JsonObject;
  level: PanelLevel;
  /** Whether the file has pages, and the level needs to be said. */
  paged: boolean;
  onRename: (name: string) => void;
  onBack: () => void;
}

/** One animation: what every definition with points has, and what comes out of the piece. */
export function MotionEditor({ name, motion, file, level, paged, onRename, onBack }: MotionEditorProps) {
  const { colors } = useLevelDefinitions(level, paged);
  const written = useWrittenDefinitions();
  const place = paged ? { level: level.level } : {};
  const setSparks: SetLook = (fields, mode) => setMotionFields(level, name, fields, mode);
  return (
    <PointsEditor
      id="motion"
      {...{ name, colors, onBack }}
      durationMs={motion.durationMs}
      frames={motion.frames}
      level={paged ? level.level : undefined}
      places={placesOf(file, usesOf(file, level.place.at, 'motions', name))}
      texts={t}
      sample={
        needsDrawing(motion)
          ? (frames) => (
              <DrawnSample
                actions={[{ do: 'play', motion: name, on: EFFECT_TARGET }]}
                definitions={{ ...written, motions: { ...written.motions, [name]: { ...motion, frames: [...frames] } } }}
                playing
                label={t.sample(name)}
                className="size-full"
              />
            )
          : undefined
      }
      onRename={(to) => defineMotion({ action: 'rename', name, to, ...place }).changed && onRename(to)}
      set={(change, mode = 'push') => defineMotion({ action: 'set', name, ...change, ...place }, { mode }).changed}
    >
      <Section id="motionMore" title={four.title}>
        <p className="m-0 pb-2 text-[11px] leading-4 text-muted">{four.hint}</p>
        <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
          {SPARKS.map((def) => (
            <FieldControl key={def.k} def={def} obj={{ ...motion }} vocab={undefined} refs={[]} inStyle takeOff={takeOffHere(def.label)} idPrefix="motion" set={fieldSetter(setSparks)} rename={() => undefined} />
          ))}
        </div>
      </Section>
    </PointsEditor>
  );
}

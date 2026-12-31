import { normalizeAngle } from 'oak-format/engine/geometry-rotation.js';
import type { Shadow } from 'oak-format/engine/model/kinds.js';
import { SHADOW_DETAILS } from 'oak-format/engine/model/look/table.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { shadowPaint } from 'oak-format/engine/render/shadow.js';
import { ROTATE_LIMIT } from 'oak-format/engine/specs/style.js';
import { runUi } from '../../commands/run';
import type { HistoryMode } from '../../store/doc';
import { LookNote } from '../styles/LookNote';
import { AngleDial } from '../ui/AngleDial';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { FieldControl } from './FieldControl';
import { shadowFields, type FieldDef } from './fields';
import { Section } from './InspectorParts';
import { fieldSetter, setterFor, type LookTarget } from './look-target';
import { ShadowPreview } from './StylePreview';
import { oneOf, Row, ToggleGroup } from './ToggleGroup';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

const SHADOWS: Readonly<Record<Shadow, string>> = texts.effects.shadows;
const QUICK_TURNS = [0, 45, 90, 180] as const;
const SHADOW_KEYS = ['shadow', ...SHADOW_DETAILS] as const;

const angleOf = (o: JsonObject): number => (typeof o.rotate === 'number' ? normalizeAngle(o.rotate) : 0);

/** The settings of a shadow, with the numbers that its name gives them. */
function detailFields(shadow: Shadow): readonly FieldDef[] {
  const paint = shadowPaint({ shadow });
  return shadowFields(paint && { shadowX: paint.x, shadowY: paint.y, shadowBlur: paint.blur, shadowOpacity: paint.opacity });
}

interface EffectsSectionProps extends LookTarget {
  /** False for what has a shadow but never turns (composite states, styles). */
  turns?: boolean;
  /** Their place is locked, and with it their turn. */
  locked?: boolean;
  /** It is the look of a style, where any value can be taken out. */
  inStyle?: boolean;
  /** How the way out of a field is said when `inStyle` is for something that is not a style. */
  takeOff?: (field: string) => string;
}

/** Shadow and turn of nodes and free shapes, one or several at once. */
export function EffectsSection({ ids = [], objs, inherited, set = setterFor(ids), turns = true, locked = false, inStyle = false, takeOff }: EffectsSectionProps) {
  const first = objs[0];
  if (!first) return null;
  const from = inherited?.shadow;
  const own = first.shadow !== undefined;
  const shadow = oneOf(SHADOWS, first.shadow ?? from?.value);
  const changed = SHADOW_DETAILS.some((key) => first[key] !== undefined || inherited?.[key] !== undefined);
  /** Its settings alone also give a shadow, which starts from the soft one. */
  const casts = shadow === undefined ? changed : shadow !== 'none';
  const angle = angleOf(first);
  const writes = (key: string): boolean => objs.some((o) => o[key] !== undefined);
  const setShadow = (next: Shadow): boolean => set({ shadow: next });
  /** The settings go away with the shadow: alone they would leave one. */
  const clearShadow = (): boolean => set(Object.fromEntries(SHADOW_KEYS.filter((key) => key === 'shadow' || writes(key)).map((key) => [key, null])));
  const turnTo = (angle: number, mode: HistoryMode = 'push'): void => {
    runUi('rotate', { ids: [...ids], angle }, { keepSelection: true, mode });
  };
  const reset = (): void => {
    const cleared = clearShadow();
    if (turns && !locked) turnTo(0, cleared ? 'coalesce' : 'push');
  };
  const touched = SHADOW_KEYS.some(writes) || (!locked && objs.some((o) => angleOf(o) !== 0));
  const held = locked ? texts.effects.locked : undefined;
  return (
    <Section id="effects" title={turns ? texts.effects.title : texts.effects.shadow}>
      <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
        <Row title={texts.effects.shadow} note={from && <LookNote field={texts.effects.shadow} own={own} inherited={from} onClear={() => void clearShadow()} />}>
          <ToggleGroup
            label={texts.effects.shadow}
            options={SHADOWS}
            glyph={(v) => <ShadowPreview value={v} />}
            value={shadow}
            implied={!own}
            onChange={(v) => void (v === undefined ? clearShadow() : setShadow(v))}
            captions
          />
        </Row>
        {casts && (
          <div role="group" aria-label={texts.effects.details} className="col-span-2 -ml-2 grid grid-cols-2 gap-x-2 gap-y-2.5 border-l-2 border-line pl-1.5">
            {detailFields(shadow ?? 'soft').map((def) => (
              <FieldControl key={def.k} def={def} obj={first} vocab={undefined} refs={[]} inherited={inherited} inStyle={inStyle} takeOff={takeOff?.(def.label)} set={fieldSetter(set)} rename={() => undefined} />
            ))}
          </div>
        )}
        {turns && (
          <>
            <Field label={texts.effects.rotate} htmlFor="f-rotate">
              <div title={held}>
                <AngleDial
                  id="f-rotate"
                  label={texts.effects.rotate}
                  min={-ROTATE_LIMIT}
                  max={ROTATE_LIMIT}
                  zero="up"
                  disabled={locked}
                  value={angle === 0 ? undefined : angle}
                  onChange={(to, typing) => turnTo(to ?? 0, typing ? 'coalesce' : 'push')}
                />
              </div>
            </Field>
            <div role="group" aria-label={texts.effects.quickTurns} className="col-span-2 flex gap-1.5">
              {QUICK_TURNS.map((degrees) => (
                <Button
                  key={degrees}
                  active={angle === degrees}
                  aria-pressed={angle === degrees}
                  aria-label={texts.effects.turnTo(degrees)}
                  title={held ?? texts.effects.turnTo(degrees)}
                  disabled={locked}
                  onClick={() => turnTo(degrees)}
                  className="min-w-0 flex-1 px-1"
                >
                  {degrees}°
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
      <Button className="mt-2.5" aria-label={turns ? texts.effects.reset : texts.effects.resetShadow} disabled={!touched} onClick={reset}>
        {texts.common.reset}
      </Button>
    </Section>
  );
}

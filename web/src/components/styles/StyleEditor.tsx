import { useRef } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import type { AnimatedRole } from 'oak-format/engine/model/look/animated.js';
import { classRefs } from 'oak-format/engine/model/four/shelves.js';
import { selectorKeys } from 'oak-format/engine/model/look/table.js';
import type { Json } from 'oak-format/engine/model/model.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { runUi } from '../../commands/run';
import type { HistoryMode } from '../../store/doc';
import { FieldControl } from '../inspector/FieldControl';
import { DressSection } from '../inspector/DressSections';
import { BORDER_FIELDS, EDGE_MARKERS, LINE_FIELDS, NODE_PAINT, PAGE_FIELDS, RADIUS_FIELD, ROUTE_FIELD, type FieldDef } from '../inspector/fields';
import { EffectsSection } from '../inspector/EffectsSection';
import { Section } from '../inspector/InspectorParts';
import { fieldSetter } from '../inspector/look-target';
import { MotionSection } from '../inspector/MotionSection';
import { BoxMotionSection } from '../inspector/OwnMotionField';
import { TextStyleSection } from '../inspector/TextStyleSection';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { Select } from '../ui/Select';
import { Glyph } from '../ui/Glyph';
import { DefinitionHead, DefinitionName } from './DefinitionParts';
import { styleName, useLevelDefinitions, type PanelLevel, type StyleItem } from './look';
import { PaintColors } from './PaintPicker';
import { offeredStyles } from './seen';
import { StyleSample } from './StyleSample';

const t = inspectorTexts();
const texts = t.styles;
const four = fourPanelTexts().inspector;

const SHAPE_FILL: FieldDef = { k: 'fill', label: t.field.fill, t: 'check' };
const COLOR: FieldDef = { k: 'color', label: t.common.color, t: 'paint', swatches: 'named', none: texts.notSet };
/** What each style without a name is for; a free arrow moves with a part of what a free shape does. */
const PIECES: Readonly<Record<string, readonly AnimatedRole[]>> = { node: ['node'], edge: ['edge'], shape: ['shape'] };
const unset = (def: FieldDef, label: string): FieldDef => (def.t === 'paint' ? { ...def, label, none: texts.notSet } : def);

/** The colours of a style; one with a name says where each one goes, because it can be on boxes and on lines. */
function paintFields(selector: string): readonly FieldDef[] {
  if (selector === 'page') return PAGE_FIELDS;
  if (selector === 'shape') return [COLOR, SHAPE_FILL];
  if (selector === 'edge') return [COLOR];
  if (selector === 'node' || selector === 'zone') return NODE_PAINT.map((def) => unset(def, def.label));
  const labels: Readonly<Record<string, string>> = { fill: texts.boxFill, stroke: texts.boxStroke };
  return [...NODE_PAINT.map((def) => unset(def, labels[def.k] ?? def.label)), { ...COLOR, label: texts.lineColor }];
}

interface BaseFieldProps {
  /** The style itself, which is not a base of its own. */
  own: string;
  bases: readonly string[];
  styles: Definitions['styles'];
  onChange: (bases: readonly string[]) => void;
}

/** The styles that a style starts from: each one can be taken off, and the list adds another. */
function BaseField({ own, bases, styles, onChange }: BaseFieldProps) {
  const list = useRef<HTMLDivElement>(null);
  const options = offeredStyles(styles).flatMap(([name]) => (name === own || bases.includes(name) ? [] : [{ value: name, label: name }]));
  return (
    <Field label={four.base} htmlFor="style-base" note={<span className="text-[11px] leading-4 text-muted">{four.baseHint}</span>}>
      {bases.length > 0 && (
        <ul aria-label={four.base} className="m-0 mb-1.5 flex list-none flex-wrap gap-1.5 p-0">
          {bases.map((name) => (
            <li key={name}>
              <Button aria-label={four.removeBase(name)} title={four.removeBase(name)} onClick={() => {
                  onChange(bases.filter((base) => base !== name));
                  list.current?.querySelector('select')?.focus();
                }} className="max-w-full px-2">
                <span className="truncate">{name}</span> <Glyph name="close" className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div ref={list}>
        <Select id="style-base" value="" blank={bases.length > 0 ? four.baseMore : four.baseNone} options={options} onChange={(name) => name !== '' && onChange([...bases, name])} />
      </div>
    </Field>
  );
}

interface StyleEditorProps {
  item: StyleItem;
  level: PanelLevel;
  /** Whether the file has pages, and the level needs to be said. */
  paged: boolean;
  /** The colours that the style can name. */
  colors: Definitions['colors'];
  /** Diagram type on the canvas: which properties do something. */
  kind: string;
  onRename: (selector: string) => void;
  onBack: () => void;
}

/** One style: its name and every property it can have, with the controls of the inspector. */
export function StyleEditor({ item: { selector, rule }, level, paged, colors, kind, onRename, onBack }: StyleEditorProps) {
  const place = paged ? { level: level.level } : {};
  const definitions = useLevelDefinitions(level, paged);
  const keys = selectorKeys(selector, kind);
  const takes = (def: { k: string }): boolean => keys.includes(def.k);
  const set = (look: Readonly<Record<string, Json>>, mode: HistoryMode = 'push'): boolean =>
    runUi('style_rule', { action: 'set_style', name: selector, look, ...place }, { mode, keepSelection: true }).changed;
  const isClass = selector.startsWith('.');
  const bases = classRefs(rule.class);
  const setBases = (next: readonly string[]): void => {
    runUi('style_rule', { action: 'set_base', name: selector, base: next.length === 0 ? null : next.map((name) => `.${name}`), ...place }, { keepSelection: true });
  };
  const rename = (name: string): void => {
    const next = `.${name}`;
    if (runUi('style_rule', { action: 'rename_style', name: selector, to: next, ...place }, { keepSelection: true }).changed) onRename(next);
  };

  const grid = (defs: readonly FieldDef[]) => (
    <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
      {defs.filter(takes).map((def) => (
        <FieldControl
          key={def.k}
          def={def}
          obj={rule}
          vocab={undefined}
          refs={[]}
          inStyle
          set={fieldSetter(set)}
          rename={() => undefined}
        />
      ))}
    </div>
  );
  return (
    <PaintColors value={colors}>
      <DefinitionHead name={styleName(selector)} back={texts.back} level={paged ? level.level : undefined} sample={<StyleSample selector={selector} rule={rule} colors={colors} />} onBack={onBack} />
      {isClass && (
        <div className="flex flex-col gap-3 px-3.5 pt-3">
          <DefinitionName id="style-name" label={texts.name} value={selector.slice(1)} onRename={rename} />
          <BaseField own={selector.slice(1)} bases={bases} styles={definitions.styles} onChange={setBases} />
        </div>
      )}
      <Section id="stylePaint" title={texts.paint}>{grid(paintFields(selector))}</Section>
      {keys.includes('opacity') && <Section id="styleBorder" title={texts.border}>{grid(selector === 'node' || selector === 'zone' ? BORDER_FIELDS : [...LINE_FIELDS, RADIUS_FIELD])}</Section>}
      {selector !== 'page' && keys.includes('textColor') && <TextStyleSection objs={[rule]} set={set} aligns={keys.includes('align')} />}
      {keys.includes('shadow') && <EffectsSection objs={[rule]} turns={false} set={set} inStyle />}
      {selector !== 'page' && keys.includes('glow') && selector !== 'edge' && <DressSection objs={[rule]} set={set} keys={keys} inStyle />}
      {keys.includes('corner') && <DressSection objs={[rule]} set={set} keys={isClass ? keys.filter((key) => key !== 'glow' && key !== 'glowColor') : keys} line inStyle />}
      {keys.includes('route') && <Section id="styleConnections" title={texts.connections}>{grid([ROUTE_FIELD, ...EDGE_MARKERS])}</Section>}
      {keys.includes('speed') ? (
        <MotionSection objs={[rule]} set={set} definitions={definitions} roles={PIECES[selector]} carries={keys.includes('carry')} inStyle />
      ) : (
        keys.includes('motion') && <BoxMotionSection objs={[rule]} set={set} definitions={definitions} roles={PIECES[selector]} />
      )}
    </PaintColors>
  );
}

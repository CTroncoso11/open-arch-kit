import type { ReactNode } from 'react';
import type { Font, TextAlign, TextVAlign } from 'oak-format/engine/specs/common.js';
import { FONT_SIZE_MAX, FONT_SIZE_MIN } from 'oak-format/engine/specs/font-size.js';
import type { Json } from 'oak-format/engine/model/model.js';
import type { InheritedValue } from '../styles/look';
import { LookNote } from '../styles/LookNote';
import { PaintPicker } from '../styles/PaintPicker';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { STROKE_SWATCHES } from '../ui/palette';
import { isInRange } from '../ui/NumberSlider';
import { Select } from '../ui/Select';
import { TextInput } from '../ui/TextInput';
import { Section } from './InspectorParts';
import { setterFor, type LookTarget } from './look-target';
import { oneOf, Row, ToggleGroup } from './ToggleGroup';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

export const TEXT_KEYS = ['textColor', 'font', 'fontSize', 'align', 'valign'] as const;
type TextKey = (typeof TEXT_KEYS)[number];

const FONTS: Readonly<Record<Font, string>> = texts.textStyle.fonts;
const ALIGNS: Readonly<Record<TextAlign, string>> = texts.textStyle.aligns;
const VALIGNS: Readonly<Record<TextVAlign, string>> = texts.textStyle.valigns;

/** Lines of the glyph: H bars are short/long on the left/right, V bars sit at the top/middle/bottom. */
const H_LINES: Readonly<Record<TextAlign, readonly [number, number][]>> = {
  left: [[2, 14], [2, 9], [2, 12]],
  center: [[2, 14], [4.5, 11.5], [3, 13]],
  right: [[2, 14], [7, 14], [4, 14]],
};
const V_LINES: Readonly<Record<TextVAlign, readonly number[]>> = { top: [2, 5], middle: [6, 9], bottom: [11, 14] };

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      {children}
    </svg>
  );
}

const hGlyph = (v: TextAlign): ReactNode => (
  <Glyph>
    {H_LINES[v].map(([a, b], i) => (
      <path key={i} d={`M${a} ${3 + i * 5}H${b}`} />
    ))}
  </Glyph>
);

const vGlyph = (v: TextVAlign): ReactNode => (
  <Glyph>
    <path d="M2 1.5H14M2 14.5H14" opacity=".35" />
    {V_LINES[v].map((y) => (
      <path key={y} d={`M4 ${y}H12`} />
    ))}
  </Glyph>
);

const str = (v: Json | undefined): string | undefined => (typeof v === 'string' ? v : undefined);

function toFontSize(text: string): number | undefined {
  const n = Number(text);
  if (text.trim() === '' || !Number.isFinite(n)) return undefined;
  return Math.round(Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, n)));
}

interface TextStyleSectionProps extends LookTarget {
  /** False for a title that keeps its place, as that of a zone. */
  aligns?: boolean;
}

/** "Texto" section shared by every element with a text style: colour, font, size and alignment. */
export function TextStyleSection({ ids, objs, inherited, set: apply = setterFor(ids), aligns = true }: TextStyleSectionProps) {
  const first = objs[0];
  if (!first) return null;
  const set = (key: TextKey, value: Json | undefined, typing = false): void => {
    apply({ [key]: value ?? null }, typing ? 'coalesce' : 'push');
  };
  const reset = (): void => void apply(Object.fromEntries(TEXT_KEYS.filter((key) => aligns || (key !== 'align' && key !== 'valign')).map((key) => [key, null])));
  const from = (key: TextKey): InheritedValue | undefined => inherited?.[key];
  const shown = (key: TextKey): Json | undefined => first[key] ?? from(key)?.value;
  const implied = (key: TextKey): boolean => first[key] === undefined;
  const note = (key: TextKey, field: string) => from(key) && <LookNote field={field} own={!implied(key)} inherited={from(key)} onClear={() => set(key, undefined)} />;
  const touched = objs.some((o) => TEXT_KEYS.some((k) => o[k] !== undefined));
  return (
    <Section id="text" title={texts.common.text}>
      <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
        <Row title={texts.textStyle.color} note={note('textColor', texts.textStyle.color)}>
          <PaintPicker label={texts.textStyle.color} value={str(shown('textColor'))} swatches={STROKE_SWATCHES} none={texts.textStyle.autoColor} onChange={(c, typing) => set('textColor', c, typing)} />
        </Row>
        <Field label={texts.textStyle.font} htmlFor="f-font" half note={note('font', texts.textStyle.font)}>
          <Select id="f-font" value={oneOf(FONTS, shown('font')) ?? ''} options={Object.entries(FONTS).map(([value, label]) => ({ value, label }))} blank={texts.field.automatic} onChange={(v) => set('font', v || undefined)} />
        </Field>
        <Field label={texts.textStyle.size} htmlFor="f-fontSize" half note={note('fontSize', texts.textStyle.size)}>
          <TextInput
            id="f-fontSize"
            type="number"
            mode="blur"
            min={FONT_SIZE_MIN}
            max={FONT_SIZE_MAX}
            step={1}
            placeholder="auto"
            value={typeof shown('fontSize') === 'number' ? String(shown('fontSize')) : ''}
            isWhole={(x) => isInRange(x, FONT_SIZE_MIN, FONT_SIZE_MAX)}
            onCommit={(x, typing) => set('fontSize', toFontSize(x), typing)}
          />
        </Field>
        {aligns && <><Row title={texts.textStyle.horizontal} note={note('align', texts.textStyle.horizontal)}>
          <ToggleGroup label={texts.textStyle.horizontal} options={ALIGNS} glyph={hGlyph} value={oneOf(ALIGNS, shown('align'))} implied={implied('align')} onChange={(v) => set('align', v)} />
        </Row>
        <Row title={texts.textStyle.vertical} note={note('valign', texts.textStyle.vertical)}>
          <ToggleGroup label={texts.textStyle.vertical} options={VALIGNS} glyph={vGlyph} value={oneOf(VALIGNS, shown('valign'))} implied={implied('valign')} onChange={(v) => set('valign', v)} />
        </Row></>}
      </div>
      <Button className="mt-2.5" disabled={!touched} onClick={reset}>
        {texts.common.reset}
      </Button>
    </Section>
  );
}

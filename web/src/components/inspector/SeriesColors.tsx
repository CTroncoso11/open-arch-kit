import { PALETTE } from 'oak-format/engine/specs/color.js';
import { paintOf } from 'oak-format/engine/model/look/resolve.js';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { ColorWell } from '../styles/ColorList';
import { useDefinitions } from '../styles/look';
import { Button } from '../ui/Button';
import { Glyph } from '../ui/Glyph';

const texts = inspectorTexts().dress;
const NEXT = [PALETTE.teal, PALETTE.amber, PALETTE.blue, PALETTE.red, PALETTE.green, PALETTE.gray] as const;

interface SeriesColorsProps {
  id: string;
  label: string;
  max: number;
  value: readonly string[];
  onChange: (next: string[], typing: boolean) => void;
}

/** The colours that the branches, the bars and the flows take in turn. */
export function SeriesColors({ id, label, max, value, onChange }: SeriesColorsProps) {
  const { colors } = useDefinitions();
  const shown = (color: string): string => {
    const paint = paintOf('fill', color, colors) ?? color;
    return paint.startsWith('#') ? paint : PALETTE.gray;
  };
  return (
    <div id={id} role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {value.map((color, i) => (
        <span key={i} className="inline-flex items-center">
          <ColorWell label={texts.seriesColor(i + 1)} value={shown(color)} onChange={(hex) => onChange(value.map((old, at) => (at === i ? hex : old)), true)} />
          <button type="button" aria-label={texts.removeSeries(i + 1)} title={texts.removeSeries(i + 1)} onClick={() => onChange(value.filter((_, at) => at !== i), false)} className="cursor-pointer rounded-sm p-0.5 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand">
            <Glyph name="close" className="size-3" />
          </button>
        </span>
      ))}
      <Button disabled={value.length >= max} onClick={() => onChange([...value, NEXT[value.length % NEXT.length] ?? PALETTE.teal], false)}>
        {texts.addSeries}
      </Button>
    </div>
  );
}

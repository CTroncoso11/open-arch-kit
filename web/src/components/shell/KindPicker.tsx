import type { DiagramType } from '../../api/schemas';
import { CAPTION } from '../ui/Field';
import { KindThumb } from './ShapeThumb';
import { shellTexts } from '../../../../src/i18n/shell.ts';

const TEXTS = shellTexts().starters;

export const STARTER_CHOICES: readonly (readonly [DiagramType, string])[] = [
  ['flow', TEXTS.flow],
  ['architecture', TEXTS.architecture],
  ['sequence', TEXTS.sequence],
  ['er', TEXTS.er],
  ['class', TEXTS.class],
  ['state', TEXTS.state],
  ['gantt', TEXTS.gantt],
  ['mindmap', TEXTS.mindmap],
  ['gitgraph', TEXTS.gitgraph],
  ['chart', TEXTS.chart],
  ['wireframe', TEXTS.wireframe],
  ['sankey', TEXTS.sankey],
  ['topic', TEXTS.topic],
];

const TILE =
  'flex cursor-pointer flex-col items-center gap-1 rounded border px-1 pt-2 pb-1.5 text-[11px] leading-tight focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default disabled:opacity-60';
const TILE_OFF = 'border-line bg-white text-blue hover:enabled:border-steel hover:enabled:bg-soft';

interface KindButtonsProps {
  id: string;
  label: string;
  busy: boolean;
  onPick: (kind: DiagramType) => void;
}

/** The same tiles as buttons: one click picks the type and acts on it. */
export function KindButtons({ id, label, busy, onPick }: KindButtonsProps) {
  return (
    <div role="group" aria-labelledby={id} className="col-span-2 flex flex-col gap-1">
      <span id={id} className={CAPTION}>
        {label}
      </span>
      <div className="grid grid-cols-4 gap-1.5">
        {STARTER_CHOICES.map(([kind, name]) => (
          <button key={kind} type="button" disabled={busy} onClick={() => onPick(kind)} className={`${TILE} ${TILE_OFF}`}>
            <KindThumb kind={kind} />
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Radio tiles with a thumbnail per diagram type (new page). */
export function KindPicker({ id, value, onChange }: { id: string; value: DiagramType; onChange: (kind: DiagramType) => void }) {
  return (
    <div role="radiogroup" aria-labelledby={id} className="col-span-2 flex flex-col gap-1">
      <span id={id} className={CAPTION}>
        {TEXTS.type}
      </span>
      <div className="grid grid-cols-4 gap-1.5">
        {STARTER_CHOICES.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={value === kind}
            onClick={() => onChange(kind)}
            className={`${TILE} ${value === kind ? 'border-brand bg-[#fdf3ea] font-bold text-navy' : TILE_OFF}`}
          >
            <KindThumb kind={kind} />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

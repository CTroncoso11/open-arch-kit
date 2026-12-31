import { lookKeys, type DressRole } from 'oak-format/engine/model/look/table.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { READY_LOOKS, readyLook, type ReadyLook } from '../../../../src/model/look/ready-looks.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { runUi } from '../../commands/run';
import { ClassField } from '../styles/ClassField';
import { useDefinitions, useInherited, useWrittenDefinitions } from '../styles/look';
import { Button } from '../ui/Button';
import { EffectsSection } from './EffectsSection';
import { FieldControl } from './FieldControl';
import { BORDER_FIELDS, FORM_FIELDS, LABEL_FIELDS, LINE_COLOR, LINE_FIELDS, NODE_PAINT, PAGE_FIELDS, TURN_FIELD, type FieldDef } from './fields';
import { Section } from './InspectorParts';
import { fieldSetter, setterFor, type LookTarget } from './look-target';
import { BoxMotionSection } from './OwnMotionField';
import { TextStyleSection } from './TextStyleSection';

const texts = inspectorTexts();

interface FieldGridProps extends LookTarget {
  fields: readonly FieldDef[];
  inStyle?: boolean;
}

/** Some properties of a look, for one element or several: the first one shows its values. */
function FieldGrid({ fields, ids, objs: [first], inherited, set = setterFor(ids), inStyle }: FieldGridProps) {
  if (!first) return null;
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
      {fields.map((def) => (
        <FieldControl key={def.k} def={def} obj={first} vocab={undefined} refs={[]} inherited={inherited} inStyle={inStyle} idPrefix="dress" set={fieldSetter(set)} rename={() => undefined} />
      ))}
    </div>
  );
}

const isLine = (role: DressRole): boolean => role === 'edge' || role === 'relation' || role === 'link';

interface DressProps extends Omit<LookTarget, 'definitions'> {
  /** What of the table of looks they take. */
  keys: readonly string[];
  line?: boolean;
  /** Their turn has a control of its own. */
  turned?: boolean;
  inStyle?: boolean;
}

/** The outline, the light and the colours of what is inside; in a line, its corners and its label. */
export function DressSection({ keys, line = false, turned = false, ...target }: DressProps) {
  const fields = [...(line ? LABEL_FIELDS : [...FORM_FIELDS, ...(turned ? [] : [TURN_FIELD])])].filter(({ k }) => keys.includes(k));
  if (fields.length === 0) return null;
  return (
    <Section id={line ? 'label' : 'shape'} title={line ? texts.dress.label : texts.dress.shape}>
      <FieldGrid fields={fields} {...target} />
    </Section>
  );
}

/** Every property that a zone or a piece of a drawing without boxes takes. */
export function WholeLook({ at, obj, role }: { at: string; obj: JsonObject; role: DressRole }) {
  const inherited = useInherited(obj, role);
  const target = { ids: [at], objs: [obj], inherited };
  const keys = lookKeys(role);
  const line = isLine(role);
  const body = (line ? [LINE_COLOR, ...LINE_FIELDS] : [...NODE_PAINT, ...BORDER_FIELDS]).filter(({ k }) => keys.includes(k));
  return (
    <>
      <Section id={line ? 'lineLook' : 'boxLook'} title={line ? texts.inspector.lineLook : texts.inspector.boxLook}>
        <FieldGrid fields={body} {...target} />
      </Section>
      <ClassField ids={[at]} objs={[obj]} role={role} />
      {keys.includes('textColor') && <TextStyleSection {...target} aligns={keys.includes('align')} />}
      {keys.includes('shadow') && <EffectsSection {...target} turns={false} />}
      <DressSection {...target} keys={keys} line={line} />
      {keys.includes('motion') && <BoxMotionSection {...target} roles={[role === 'zone' ? 'zone' : 'node']} />}
    </>
  );
}

/** A small drawing of a ready look: its page with a box, a line and its zone. */
function ReadySample({ look }: { look: ReadyLook }) {
  const { page, zone, node, edge } = readyLook(look);
  const color = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
  const radius = typeof node.radius === 'number' ? node.radius / 4 : 0;
  return (
    <svg viewBox="0 0 72 40" aria-hidden className="h-10 w-full rounded-sm" preserveAspectRatio="xMidYMid slice">
      <rect width="72" height="40" fill={color(page.fill)} />
      {color(page.aura) && <circle cx="8" cy="2" r="22" fill={color(page.aura)} opacity=".6" />}
      {color(page.auraTo) && <circle cx="66" cy="38" r="22" fill={color(page.auraTo)} opacity=".6" />}
      <rect x="5" y="6" width="62" height="28" rx={radius} fill={color(zone.fill)} stroke={color(zone.stroke)} strokeWidth=".8" strokeDasharray={zone.line === 'dashed' ? '3 2' : zone.line === 'dotted' ? '1 1.5' : undefined} />
      <path d="M28 20H44" stroke={color(edge.color)} strokeWidth="1.4" />
      {[11, 44].map((x) => (
        <rect key={x} x={x} y="14" width="17" height="12" rx={radius} fill={color(node.fill)} stroke={color(node.stroke)} />
      ))}
    </svg>
  );
}

/** What goes for the whole drawing: a ready look, or its background part by part. */
export function PageLookSections() {
  const written = useWrittenDefinitions();
  const { styles } = useDefinitions();
  const own = written.styles.page ?? {};
  const inherited = styles.page === undefined || written.styles.page !== undefined ? undefined : Object.fromEntries(Object.entries(styles.page).map(([key, value]) => [key, { selector: 'page', value, from: 'style' as const }]));
  return (
    <>
      <Section id="readyLooks" title={texts.dress.ready}>
        <p className="m-0 pb-2 text-[11px] leading-4 text-muted">{texts.dress.readyHint}</p>
        <div className="grid grid-cols-3 gap-1.5">
          {READY_LOOKS.map((look) => (
            <button
              key={look}
              type="button"
              aria-label={texts.dress.apply(texts.dress.looks[look])}
              onClick={() => runUi('look_apply', { look }, { keepSelection: true })}
              className="flex min-w-0 cursor-pointer flex-col gap-1 rounded border border-line bg-white p-1 text-[11px] text-ink hover:border-brand focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default"
            >
              <ReadySample look={look} />
              <span className="truncate">{texts.dress.looks[look]}</span>
            </button>
          ))}
        </div>
        <Button className="mt-2.5" onClick={() => runUi('look_apply', { look: 'none' }, { keepSelection: true })}>
          {texts.dress.clear}
        </Button>
      </Section>
      <Section id="page" title={texts.dress.page}>
        <p className="m-0 pb-2 text-[11px] leading-4 text-muted">{texts.dress.pageHint}</p>
        <FieldGrid fields={PAGE_FIELDS} objs={[own]} inherited={inherited} set={(look, mode = 'push') => runUi('style_rule', { action: 'set_style', name: 'page', look }, { mode, keepSelection: true }).changed} />
      </Section>
    </>
  );
}

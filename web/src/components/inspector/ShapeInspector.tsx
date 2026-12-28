import { openNextFromSelection } from '../canvas/next-menu';
import type { Json, JsonObject, ShapeKind } from 'oak-format/engine/model/model.js';
import { isStyleField } from '../../../../src/model/fields.ts';
import { findShape, freeShapeFields, shapeKind, shapeLabel, type FreeShapeField } from 'oak-format/engine/model/shapes.js';
import { runUi } from '../../commands/run';
import { deleteSelection, duplicateSelection } from '../canvas/actions';
import { groupSelection } from '../canvas/shape-actions';
import { Button } from '../ui/Button';
import { ClassField } from '../styles/ClassField';
import { useInherited, type InheritedValue } from '../styles/look';
import { LookNote } from '../styles/LookNote';
import { PaintPicker } from '../styles/PaintPicker';
import { NAMED_SWATCHES } from '../ui/palette';
import { EffectsSection } from './EffectsSection';
import { FieldControl } from './FieldControl';
import { LiveTableSection } from './LiveTableSection';
import { DASH_FIELD, HEAD_SIZE_FIELD, LINE_FIELD, OPACITY_FIELD, RADIUS_FIELD, ROUTE_FIELD, WEIGHT_FIELD, type FieldDef } from './fields';
import { MotionSection } from './MotionSection';
import { BoxMotionSection } from './OwnMotionField';
import { OrderSection } from './OrderSection';
import { TableRowsField } from './TableRowsField';
import { ChartShapeSection } from './parts/ChartShapeSection';
import { TapSection } from './TapSection';
import { TextStyleSection } from './TextStyleSection';
import { Actions, Note, Section, Shell } from './InspectorParts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

const TEXT: FieldDef = { k: 'text', label: texts.common.text, t: 'textarea' };
const BOX_FIELDS: readonly FieldDef[] = [
  TEXT,
  { k: 'width', label: texts.field.width, t: 'num', min: 8, step: 8, placeholder: 'auto', half: true },
  { k: 'height', label: texts.field.height, t: 'num', min: 8, step: 8, placeholder: 'auto', half: true },
  { k: 'fill', label: texts.field.fill, t: 'check' },
];

/** A free shape rounds its corners more than a style can say: a pill has 999. */
const SHAPE_RADIUS_MAX = 999;

function freeFieldDef(field: FreeShapeField): FieldDef {
  switch (field) {
    case 'radius':
      return { ...RADIUS_FIELD, max: SHAPE_RADIUS_MAX, slideMax: RADIUS_FIELD.max };
    case 'line':
      return LINE_FIELD;
    case 'weight':
      return WEIGHT_FIELD;
    case 'start':
      return { k: 'start', label: texts.field.startEnd, t: 'select', opts: 'edgeMarker', half: true, implied: 'none' };
    case 'end':
      return { k: 'end', label: texts.field.finalEnd, t: 'select', opts: 'edgeMarker', half: true, implied: 'arrow' };
    case 'route':
      return ROUTE_FIELD;
    case 'direction':
      return {
        k: 'direction',
        label: texts.field.direction,
        t: 'choice',
        options: texts.shape.directions,
        implied: 'right',
      };
    case 'fixed':
      return { k: 'fixed', label: texts.field.keepRatio, t: 'check', half: true };
    case 'icon':
      return { k: 'icon', label: texts.field.icon, t: 'icon' };
    case 'rows':
      return { k: 'rows', label: texts.field.rows, t: 'rows' };
    case 'header':
      return { k: 'header', label: texts.field.header, t: 'check', half: true };
    case 'listStyle':
      return {
        k: 'listStyle',
        label: texts.field.listStyle,
        t: 'choice',
        options: texts.shape.listStyles,
        implied: 'none',
      };
  }
}

/** What goes right after a field, because it says more of the same. */
const FOLLOWERS: Partial<Record<FreeShapeField, FieldDef>> = { line: DASH_FIELD, weight: OPACITY_FIELD, end: HEAD_SIZE_FIELD };

function shapeFields(kind: ShapeKind): readonly FieldDef[] {
  // The text of a chart is its title, which goes with its data.
  const base = kind === 'arrow' ? [TEXT] : kind === 'chart' ? BOX_FIELDS.filter(({ k }) => k !== TEXT.k) : BOX_FIELDS;
  return [...base, ...freeShapeFields(kind).flatMap((field) => [freeFieldDef(field), FOLLOWERS[field] ?? []].flat())];
}

const historyMode = (typing: boolean): 'coalesce' | 'push' => (typing ? 'coalesce' : 'push');

function setShapeField(id: string, key: string, value: Json | undefined, typing: boolean): void {
  const mode = historyMode(typing);
  if (key === 'text') {
    runUi('set_text', { id, text: typeof value === 'string' ? value : '' }, { mode });
    return;
  }
  if (key === 'width' || key === 'height') {
    if (typeof value === 'number') runUi('resize', { ids: [id], [key]: value }, { mode });
    else runUi('resize', { ids: [id], reset: true }, { mode });
    return;
  }
  if (isStyleField(key)) {
    runUi('style', { ids: [id], [key]: value ?? null }, { mode });
    return;
  }
  runUi('set_fields', { ids: [id], fields: { [key]: value ?? null } }, { mode });
}

function ColorSection({ ids, own, inherited }: { ids: readonly string[]; own: Json | undefined; inherited: InheritedValue | undefined }) {
  const value = own ?? inherited?.value;
  const set = (color: string | undefined, typing: boolean): void => {
    runUi('style', { ids: [...ids], color: color ?? null }, { mode: historyMode(typing) });
  };
  return (
    <Section
      title={texts.common.color}
      note={inherited && <LookNote field={texts.common.color} own={own !== undefined} inherited={inherited} onClear={() => set(undefined, false)} />}
    >
      <PaintPicker value={typeof value === 'string' ? value : undefined} swatches={NAMED_SWATCHES} none={texts.shape.themeColor} onChange={set} />
    </Section>
  );
}

function GroupActions({ grouped, many, next = false }: { grouped: boolean; many: boolean; next?: boolean }) {
  return (
    <Actions>
      {next && (
        <Button title={texts.shape.addNextHint} onClick={() => openNextFromSelection()}>
          {texts.common.addNext}
        </Button>
      )}
      {many && <Button onClick={() => groupSelection(false)}>{texts.shape.groupButton}</Button>}
      {grouped && <Button onClick={() => groupSelection(true)}>{texts.shape.ungroupButton}</Button>}
      <Button onClick={duplicateSelection}>{texts.common.duplicate}</Button>
      <Button variant="danger" onClick={deleteSelection}>
        {texts.common.remove}
      </Button>
    </Actions>
  );
}

/** Inspector of free shapes (any diagram type): text, colour, fill and size; several selected share colour and grouping. */
export function ShapeInspector({ doc, ids }: { doc: JsonObject; ids: string[] }) {
  const shapes = ids.map((id) => findShape(doc, id)).filter((s): s is JsonObject => s !== undefined);
  const first = shapes[0];
  const inherited = useInherited(first, first && shapeKind(first) === 'arrow' ? 'arrow' : 'shape');
  if (!first) return null;
  const textual = shapes.filter((s) => shapeKind(s) !== 'arrow');
  const textualIds = textual.map((s) => String(s.id));
  const arrows = shapes.filter((s) => shapeKind(s) === 'arrow');
  const grouped = shapes.some((s) => typeof s.group === 'string');
  if (shapes.length > 1) {
    const groups = new Set(shapes.map((s) => s.group));
    const name = groups.size === 1 && typeof first.group === 'string' ? texts.shape.groupName(first.group) : texts.shape.count(shapes.length);
    return (
      <Shell tag={texts.shape.tag} name={name}>
        <ColorSection ids={ids} own={first.color} inherited={inherited.color} />
        <ClassField ids={shapes.map((s) => String(s.id))} objs={shapes} />
        <TextStyleSection ids={textualIds} objs={textual} inherited={textual[0] === first ? inherited : undefined} />
        <EffectsSection ids={textualIds} objs={textual} inherited={textual[0] === first ? inherited : undefined} />
        <BoxMotionSection ids={textualIds} objs={textual} inherited={textual[0] === first ? inherited : undefined} roles={['shape']} />
        <MotionSection ids={arrows.map((s) => String(s.id))} objs={arrows} inherited={arrows[0] === first ? inherited : undefined} roles={['arrow']} />
        <OrderSection />
        <GroupActions grouped={grouped} many={groups.size > 1 || first.group === undefined} />
      </Shell>
    );
  }
  const kind = shapeKind(first);
  const id = String(first.id);
  const fields = shapeFields(kind);
  return (
    <Shell tag={shapeLabel(first)} name={id}>
      {kind === 'chart' && <ChartShapeSection shape={first} />}
      <div className="grid grid-cols-2 gap-x-2 gap-y-2.5 px-3.5">
        {fields.map((def) =>
          def.t === 'rows' ? (
            <div key={def.k} className="col-span-2">
              <TableRowsField shapeId={id} shape={first} />
            </div>
          ) : (
            <FieldControl
              key={def.k}
              def={def}
              obj={first}
              vocab={undefined}
              refs={[]}
              inherited={inherited}
              set={(k, v, typing) => setShapeField(id, k, v, typing)}
              rename={() => undefined}
            />
          ),
        )}
      </div>
      <div className="px-3.5 pt-3">
        <Button onClick={() => runUi('resize', { ids: [id], reset: true })}>{texts.common.resetSize}</Button>
      </div>
      <ColorSection ids={[id]} own={first.color} inherited={inherited.color} />
      <ClassField ids={[id]} objs={[first]} role={kind === 'arrow' ? 'arrow' : 'shape'} />
      {kind !== 'arrow' && <TextStyleSection ids={[id]} objs={[first]} inherited={inherited} />}
      {kind !== 'arrow' && <EffectsSection ids={[id]} objs={[first]} inherited={inherited} />}
      {kind === 'arrow' ? <MotionSection ids={[id]} objs={[first]} inherited={inherited} roles={['arrow']} /> : <BoxMotionSection ids={[id]} objs={[first]} inherited={inherited} roles={['shape']} />}
      {kind === 'table' && <LiveTableSection id={id} obj={first} rowsKey="tableRows" />}
      {kind !== 'arrow' && <TapSection id={id} />}
      {grouped && (
        <Section title={texts.common.group}>
          <Note>{texts.shape.inGroup(String(first.group))}</Note>
        </Section>
      )}
      <OrderSection />
      <GroupActions grouped={grouped} many={false} next={kind !== 'arrow'} />
      <Section title={texts.common.shortcuts}>
        <Note>{texts.shape.gestures}</Note>
      </Section>
    </Shell>
  );
}

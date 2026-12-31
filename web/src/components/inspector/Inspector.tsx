import { Fragment, lazy, Suspense, useEffect, type ReactNode } from 'react';
import type { Json, JsonObject, SelectionParts, VisualKind } from 'oak-format/engine/model/model.js';
import { attachedOwner, edgeEnds, graphKind, isLocked, lockTest } from 'oak-format/engine/model/ops.js';
import { findShape, shapeKind } from 'oak-format/engine/model/shapes.js';
import { fieldSetFor, isStyleField } from '../../../../src/model/fields.ts';
import { isGraphKind } from 'oak-format/engine/model/graph-keys.js';
import { currentDefinitions, useCodec, useDoc, useParsedDoc, useView } from '../../store/doc';
import { setAtPath } from '../../store/four-commands';
import { countOf, selectionParts, type SelectedParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { isPartKind } from '../../spec/parts';
import { useCurrentFile, useViewKind, useWorkspace } from '../../store/workspace';
import type { AnimatedRole } from 'oak-format/engine/model/look/animated.js';
import { edgeRole, isLookKey, lookKeys, type LookRole } from 'oak-format/engine/model/look/table.js';
import { BodySection } from '../bodies/BodySection';
import { ClassField } from '../styles/ClassField';
import { useInherited } from '../styles/look';
import { deleteSelection, duplicateSelection } from '../canvas/actions';
import { groupChoices, groupSelection } from '../canvas/shape-actions';
import { edgeRef, runUi } from '../../commands/run';
import { edgeTargets } from '../canvas/EdgeLook';
import { openNextFromSelection } from '../canvas/next-menu';
import { ELEMENT_TAG, FORMAT_NAME, isVisualKind, KIND_LABEL } from '../shell/kinds';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Glyph } from '../ui/Glyph';
import { fieldsForNodes, readTarget, targetOf, type Target } from './edit';
import { EdgeRoute } from './EdgeRoute';
import { EdgesSection } from './EdgesSection';
import { EffectsSection } from './EffectsSection';
import { LatencySection } from './LatencySection';
import { LiveTableSection } from './LiveTableSection';
import { MeterSection } from './MeterSection';
import { TapSection } from './TapSection';
import { DressSection, PageLookSections, WholeLook } from './DressSections';
import { FieldControl } from './FieldControl';
import { FIELDS, NODE_LOOK, type FieldDef, type FieldSet } from './fields';
import { MotionSection } from './MotionSection';
import { BoxMotionSection } from './OwnMotionField';
import { OrderSection } from './OrderSection';
import { PartInspector } from './PartInspector';
import { TemplateField } from './TemplateField';
import { boxPath } from '../elements/box-parts';
import { boxFinder, refNamer } from './refs';
import { BoxPartsFields } from '../elements/BoxPartsFields';
import { boxParts, portNames } from 'oak-format/engine/model/four/box-parts.js';
import { ShapeInspector } from './ShapeInspector';
import { TextStyleSection } from './TextStyleSection';
import { PageFileNote } from '../shell/pages/PageFileNote';
import { Actions, Note, Section, Shell, ShortcutList } from './InspectorParts';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { historyMode } from './set-fields';

const texts = inspectorTexts();

const BoxData = lazy(() => import('../data/BoxData').then((m) => ({ default: m.BoxData })));

const ALIGN_BUTTONS = [
  ['left', 'alignLeft', texts.inspector.alignLeft],
  ['center', 'alignCenter', texts.inspector.alignCenter],
  ['right', 'alignRight', texts.inspector.alignRight],
  ['top', 'alignTop', texts.inspector.alignTop],
  ['middle', 'alignMiddle', texts.inspector.alignMiddle],
  ['bottom', 'alignBottom', texts.inspector.alignBottom],
] as const;

/** Group and Ungroup, when they do something with what is selected. */
function GroupButtons() {
  const selection = useSelection((s) => s.selection);
  const doc = useParsedDoc();
  const { group, ungroup } = doc ? groupChoices(doc, selection) : { group: false, ungroup: false };
  return (
    <>
      {group && <Button onClick={() => groupSelection(false)}>{texts.shape.groupButton}</Button>}
      {ungroup && <Button onClick={() => groupSelection(true)}>{texts.shape.ungroupButton}</Button>}
    </>
  );
}

function NodeActions({ next = false }: { next?: boolean }) {
  return (
    <Actions>
      {next && (
        <Button className="focus-visible:outline-navy!" title={texts.inspector.addNextNodeHint} onClick={() => openNextFromSelection()}>
          {texts.common.addNext}
        </Button>
      )}
      <GroupButtons />
      <Button onClick={duplicateSelection}>{texts.common.duplicate}</Button>
      <Button variant="danger" onClick={deleteSelection}>
        {texts.common.remove}
      </Button>
    </Actions>
  );
}

const hasSizeOverride = (obj: JsonObject): boolean => typeof obj.w === 'number' || typeof obj.h === 'number' || typeof obj.width === 'number';

const DISTRIBUTE_BUTTONS = [
  ['h', 'distributeH', texts.inspector.distributeHorizontal],
  ['v', 'distributeV', texts.inspector.distributeVertical],
] as const;

/** `boxes`: every selected element with a shadow and a turn, free shapes included. `styled`: these and the free arrows, which take a style too. */
function MultiSelection({ doc, ids, boxes, styled = boxes }: { doc: JsonObject; ids: string[]; boxes: readonly JsonObject[]; styled?: readonly JsonObject[] }) {
  const isHeld = lockTest(doc);
  const locked = ids.every(isHeld);
  const nodes = ids.map(boxFinder(doc)).filter((n): n is JsonObject => n !== undefined);
  const first = nodes[0];
  const kind = typeof doc.type === 'string' ? doc.type : undefined;
  const inherited = useInherited(first, 'node');
  // What is selected beside these boxes stays selected.
  const keepSelection = useSelection((s) => s.selection.kind !== 'node');
  const setField = (key: string, value: Json | undefined, typing: boolean): void => {
    const mode = historyMode(typing);
    if (isStyleField(key)) runUi('style', { ids, [key]: value ?? null }, { mode, keepSelection });
    else runUi('set_fields', { ids, fields: { [key]: value ?? null } }, { mode, keepSelection });
  };
  return (
    <>
      <Section id="align" title={texts.inspector.align}>
        <div className="grid grid-cols-3 gap-1.5">
          {ALIGN_BUTTONS.map(([mode, icon, label]) => (
            <Button key={mode} onClick={() => runUi('align', { ids, mode }, { keepSelection })} className="px-1">
              <Glyph name={icon} className="size-4" />
              {label}
            </Button>
          ))}
        </div>
      </Section>
      <Section id="distribute" title={texts.inspector.distribute}>
        <div className="grid grid-cols-2 gap-1.5">
          {DISTRIBUTE_BUTTONS.map(([axis, icon, label]) => (
            <Button
              key={axis}
              disabled={ids.length < 3}
              title={ids.length < 3 ? texts.inspector.needThree : texts.inspector.distributeHint}
              onClick={() => runUi('distribute', { ids, axis }, { keepSelection })}
              className="px-1"
            >
              <Glyph name={icon} className="size-4" />
              {label}
            </Button>
          ))}
        </div>
      </Section>
      {first && (
        <Section id="color" title={texts.common.color}>
          <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
            {(isGraphKind(kind) ? fieldsForNodes(NODE_LOOK, kind, nodes) : NODE_LOOK).map((def) => (
              <FieldControl key={def.k} def={def} obj={first} vocab={undefined} refs={[]} inherited={inherited} set={setField} rename={() => undefined} />
            ))}
          </div>
        </Section>
      )}
      {styled.length > 0 && <ClassField ids={styled.map(idOf)} objs={styled} />}
      <TextStyleSection ids={ids} objs={nodes} inherited={inherited} />
      <EffectsSection ids={boxes.map(idOf)} objs={boxes} inherited={inherited} locked={boxes.every((o) => isHeld(idOf(o)))} />
      <DressSection ids={ids} objs={nodes} inherited={inherited} keys={lookKeys('node')} turned />
      <BoxMotionSection ids={boxes.map(idOf)} objs={boxes} inherited={inherited} roles={rolesIn(doc, boxes)} />
      <Section id="position" title={texts.inspector.position}>
        <LockToggle ids={ids} checked={locked} label={texts.inspector.lockMany} />
      </Section>
      <OrderSection />
      <NodeActions />
    </>
  );
}

const idOf = (o: JsonObject): string => String(o.id);

/** The selected nodes and free shapes, without the arrows: they turn by moving their ends. */
function boxesOf(doc: JsonObject, sel: Pick<SelectionParts, 'nodes' | 'shapes'>): JsonObject[] {
  const shapes = sel.shapes.map((id) => findShape(doc, id)).filter((s) => s !== undefined && shapeKind(s) !== 'arrow');
  return [...sel.nodes.map(boxFinder(doc)), ...shapes].filter((o) => o !== undefined);
}

function rolesIn(doc: JsonObject, boxes: readonly JsonObject[]): AnimatedRole[] {
  const boxOf = boxFinder(doc);
  return boxes.map((o) => (boxOf(idOf(o)) ? 'node' : 'shape'));
}

const counted = (n: number, say: (n: number) => string): string[] => (n === 0 ? [] : [say(n)]);

/** Several kinds of elements at once; the nodes among them keep their own tools when there are two or more. */
function MixedSelection({ doc, sel, tools }: { doc: JsonObject; sel: SelectedParts; tools: boolean }) {
  const what = [
    ...counted(sel.nodes.length, texts.inspector.nodes),
    ...counted(sel.shapes.length, texts.inspector.shapes),
    ...counted(sel.zones.length, texts.inspector.zones),
    ...counted(sel.edges.length, canvasTexts().several.edges),
  ].join(', ');
  const boxes = boxesOf(doc, tools ? sel : { nodes: [], shapes: sel.shapes });
  const nodes = tools ? sel.nodes.map(boxFinder(doc)) : [];
  const styled = [...nodes, ...sel.shapes.map((id) => findShape(doc, id))].filter((o) => o !== undefined);
  const first = boxes[0];
  const inherited = useInherited(first, tools && sel.nodes.length > 0 ? 'node' : 'shape');
  const kind = graphKind(doc);
  const edges = kind && sel.edges.length > 0 ? edgeTargets(doc, kind, sel.edges) : undefined;
  if (sel.nodes.length + sel.shapes.length + sel.zones.length === 0) {
    return (
      <>
        {edges && <EdgesSection targets={edges} />}
        <Actions>
          <Button variant="danger" onClick={deleteSelection}>
            {texts.common.remove}
          </Button>
        </Actions>
      </>
    );
  }
  return (
    <>
      <Note>{texts.inspector.movedTogether(what)}</Note>
      {edges && <EdgesSection targets={edges} />}
      {tools && sel.nodes.length > 1 ? (
        <MultiSelection doc={doc} ids={sel.nodes} boxes={boxes} styled={styled} />
      ) : (
        <>
          <ClassField ids={styled.map(idOf)} objs={styled} />
          <EffectsSection ids={boxes.map(idOf)} objs={boxes} inherited={inherited} locked={boxes.map(idOf).every(lockTest(doc))} />
          <BoxMotionSection ids={boxes.map(idOf)} objs={boxes} inherited={inherited} roles={rolesIn(doc, boxes)} />
          <OrderSection />
          <NodeActions />
        </>
      )}
    </>
  );
}

function LockToggle({ ids, checked, label }: { ids: readonly string[]; checked: boolean; label: string }) {
  return (
    <Checkbox
      id="f-locked"
      label={label}
      checked={checked}
      title={texts.inspector.lockHint}
      onChange={(on) => runUi('lock', { ids: [...ids], locked: on }, { keepSelection: true })}
      className="text-ink"
    />
  );
}

interface TargetEditorProps {
  doc: JsonObject;
  kind: VisualKind;
  target: Target;
  obj: JsonObject;
  set: FieldSet;
  /** The node is selected itself (not through an attached box): it can open "what comes next". */
  canNext: boolean;
}

/** The kinds whose connections can carry a body and a latency. */
const WITH_BODIES: ReadonlySet<VisualKind> = new Set(['architecture', 'flow', 'state']);

/** The part of the table of looks that a selected element follows; none for a zone, a lane or the page. */
function roleOf(kind: VisualKind, target: Target): LookRole | undefined {
  if (target.kind === 'edge') return edgeRole(kind);
  return target.kind === 'node' || (target.kind === 'zone' && kind === 'state') ? 'node' : undefined;
}

function TargetEditor({ doc, kind, target, obj, set, canNext }: TargetEditorProps) {
  const vocab = useWorkspace((s) => s.vocab);
  const refs = [...edgeEnds(doc), ...(target.kind === 'edge' ? portNames(boxParts(doc, currentDefinitions())) : [])];
  const refName = refNamer(doc, vocab);
  const endName = (v: Json | undefined): string => {
    const end = typeof v === 'string' ? v : '?';
    return refName(end) ?? end;
  };

  const fields = target.kind === 'node' ? fieldsForNodes(FIELDS[set], kind, [obj]) : FIELDS[set];
  const role = roleOf(kind, target);
  const inherited = useInherited(role && obj, role);
  const ref = target.kind === 'edge' ? edgeRef(target.index) : target.kind === 'root' ? undefined : target.id;
  const route = target.kind === 'edge' ? <EdgeRoute doc={doc} index={target.index} /> : undefined;
  /** Sides go right under the route picker; field sets without one show them before the ends. */
  const routeBefore = fields.some((f) => f.k === 'route') ? undefined : 'from';

  const setValue = (key: string, value: Json | undefined, typing: boolean): void => {
    const mode = historyMode(typing);
    if (target.kind === 'root') {
      runUi('diagram_settings', { [key]: value ?? null }, { mode });
      return;
    }
    if (ref === undefined) return;
    if (key === 'label' || key === 'title') {
      // Without a text of its own, a box has again that of its template.
      const path = value === undefined && target.kind === 'node' && inherited[key] !== undefined ? boxPath(target.id) : undefined;
      if (path !== undefined) {
        setAtPath(path, { [key]: null }, mode);
        return;
      }
      runUi('set_text', { id: ref, text: typeof value === 'string' ? value : '' }, { mode });
      return;
    }
    if (key === 'from' || key === 'to') {
      if (target.kind === 'edge' && typeof value === 'string') {
        runUi('reconnect_edge', { id: ref, end: key, node: value }, { mode });
      }
      return;
    }
    if (isStyleField(key)) {
      runUi('style', { ids: [ref], [key]: value ?? null }, { mode });
      return;
    }
    runUi('set_fields', { ids: [ref], fields: { [key]: value ?? null } }, { mode });
  };

  const isLook = ({ k }: FieldDef): boolean => role !== undefined && isLookKey(k);
  /** They go together in every list of fields. */
  const looks = fields.filter(isLook);
  const lookAt = looks[0] ? fields.indexOf(looks[0]) : fields.length;
  const gridOf = (defs: readonly FieldDef[]): ReactNode => (
    <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
      {defs.map((def) => (
        <Fragment key={def.k}>
          {route && def.k === routeBefore && route}
          <FieldControl
            def={def}
            obj={obj}
            vocab={vocab}
            refs={refs}
            refName={refName}
            doc={doc}
            edgeIndex={target.kind === 'edge' ? target.index : undefined}
            inherited={inherited}
            set={setValue}
            rename={rename}
          />
          {route && def.k === 'route' && route}
        </Fragment>
      ))}
    </div>
  );

  const rename = (raw: string): void => {
    if (target.kind === 'root' || target.kind === 'edge') return;
    const next = raw.trim();
    if (next === target.id) return;
    runUi('rename', { id: target.id, to: next });
  };

  return (
    <>
      {target.kind === 'edge' && (
        <div className="flex min-w-0 items-center gap-1.5 px-3.5 pb-3 text-xs text-navy">
          <span className="truncate">{endName(obj.from)}</span> <span className="text-muted">→</span> <span className="truncate">{endName(obj.to)}</span>
        </div>
      )}
      <div className="px-3.5">{gridOf(fields.slice(0, lookAt))}</div>
      {target.kind === 'node' && (
        <div className="px-3.5 pt-1 pb-3">
          <TemplateField id={target.id} obj={obj} />
        </div>
      )}
      {target.kind === 'node' && <BoxPartsFields id={target.id} doc={doc} />}
      {target.kind === 'node' && (
        <Suspense fallback={<div aria-busy className="h-24" />}>
          <BoxData id={target.id} />
        </Suspense>
      )}
      {looks.length > 0 && <Section id={target.kind === 'edge' ? 'lineLook' : 'boxLook'} title={target.kind === 'edge' ? texts.inspector.lineLook : texts.inspector.boxLook}>{gridOf(looks)}</Section>}
      {looks.length > 0 && <div className="px-3.5 pt-5">{gridOf(fields.slice(lookAt + looks.length))}</div>}
      {set === 'flowNode' && obj.kind === 'connector' && (
        <div className="px-3.5 pt-2">
          <Note>{texts.inspector.shortText}</Note>
        </div>
      )}
      {target.kind === 'node' && hasSizeOverride(obj) && (
        <div className="px-3.5 pt-3">
          <Button onClick={() => runUi('resize', { ids: [target.id], reset: true })}>{texts.common.resetSize}</Button>
        </div>
      )}
      {role && ref !== undefined && <ClassField ids={[ref]} objs={[obj]} role={role} />}
      {target.kind === 'node' && <TextStyleSection ids={[target.id]} objs={[obj]} inherited={inherited} />}
      {target.kind === 'node' && <EffectsSection ids={[target.id]} objs={[obj]} inherited={inherited} locked={isLocked(doc, target.id)} />}
      {target.kind === 'zone' && kind === 'state' && <EffectsSection ids={[target.id]} objs={[obj]} inherited={inherited} turns={false} />}
      {role && ref !== undefined && <DressSection ids={[ref]} objs={[obj]} inherited={inherited} keys={lookKeys(role)} line={target.kind === 'edge'} turned={target.kind === 'node'} />}
      {(target.kind === 'lane' || (target.kind === 'zone' && kind !== 'state')) && <WholeLook at={target.id} obj={obj} role="zone" />}
      {role === 'node' && ref !== undefined && <BoxMotionSection ids={[ref]} objs={[obj]} inherited={inherited} roles={['node']} />}
      {target.kind === 'edge' && <MotionSection ids={[edgeRef(target.index)]} objs={[obj]} inherited={inherited} roles={['edge']} carries />}
      {target.kind === 'edge' && WITH_BODIES.has(kind) && (
        <>
          <LatencySection connection={edgeRef(target.index)} obj={obj} />
          <BodySection holder={{ connection: edgeRef(target.index) }} value={obj.body} />
        </>
      )}
      {target.kind === 'node' && kind === 'architecture' && (
        <>
          <LiveTableSection id={target.id} obj={obj} rowsKey="rows" />
          <MeterSection id={target.id} obj={obj} />
        </>
      )}
      {target.kind === 'node' && <TapSection id={target.id} />}
      {target.kind === 'node' && (
        <div className="px-3.5 pt-3">
          <LockToggle ids={[target.id]} checked={isLocked(doc, target.id)} label={texts.inspector.lockOne} />
        </div>
      )}
      {target.kind === 'node' && <OrderSection />}
      {target.kind === 'node' && <NodeActions next={canNext} />}
      {target.kind === 'edge' && (
        <Actions>
          <Button onClick={() => runUi('reverse_edge', { id: edgeRef(target.index) })}>
            <Glyph name="swap" className="size-4" />
            {texts.inspector.reverse}
          </Button>
          <Button variant="danger" onClick={deleteSelection}>
            {texts.common.remove}
          </Button>
        </Actions>
      )}
      {(target.kind === 'zone' || target.kind === 'lane') && (
        <Actions>
          <GroupButtons />
          <Button variant="danger" onClick={deleteSelection}>
            {target.kind === 'lane' ? texts.inspector.removeLane : ZONE_DELETE[kind]}
          </Button>
        </Actions>
      )}
      {target.kind === 'root' && <PageLookSections />}
      {target.kind === 'root' && (
        <Section id="shortcuts" title={texts.common.shortcuts}>
          <ShortcutList />
        </Section>
      )}
    </>
  );
}

function InvalidCode() {
  return (
    <Shell tag={texts.inspector.errorTag} name={texts.inspector.invalidCode}>
      <Note bad>{texts.inspector.invalidCodeHint}</Note>
    </Shell>
  );
}

function tagFor(target: Target, kind: VisualKind): string {
  if (target.kind === 'root') return texts.common.diagram;
  if (target.kind === 'lane') return texts.common.lane;
  return ELEMENT_TAG[kind][target.kind];
}

const KEEP_NODES = texts.inspector.removeZone;
const ZONE_DELETE: Record<VisualKind, string> = {
  architecture: KEEP_NODES,
  flow: KEEP_NODES,
  er: KEEP_NODES,
  class: texts.inspector.removeNamespace,
  state: texts.inspector.removeWithContent,
};

/** A selected attached box (state note) edits its owner. */
function resolveTarget(doc: JsonObject | undefined, target: Target | undefined): Target | undefined {
  if (!doc || target?.kind !== 'node') return target;
  const owner = attachedOwner(doc, target.id);
  return owner === undefined ? target : { kind: 'node', id: owner };
}

function targetName(target: Target, obj: JsonObject, fallback: string): string {
  if (target.kind === 'edge') return `#${target.index + 1}`;
  if (target.kind === 'root') return typeof obj.title === 'string' && obj.title ? obj.title : fallback;
  return target.id;
}

export function Inspector() {
  const file = useCurrentFile();
  const kind = useViewKind();
  const view = useView();
  const codec = useCodec();
  const doc = useParsedDoc();
  const loading = useDoc((s) => s.loading);
  const selection = useSelection((s) => s.selection);
  const target = resolveTarget(doc, targetOf(selection));
  const obj = doc && target ? readTarget(doc, target) : undefined;
  const stale = !isPartKind(kind) && selection.kind !== 'shape' && !!doc && !!target && !obj;

  useEffect(() => {
    if (stale) useSelection.getState().clear();
  }, [stale]);

  if (!file) {
    return (
      <Shell tag="—" name={texts.inspector.noFile}>
        <Note>{texts.inspector.pickFile}</Note>
      </Shell>
    );
  }
  if (!codec.editable) {
    return (
      <Shell tag={KIND_LABEL[file.kind]} name={file.title || file.path}>
        <Note>
          {texts.inspector.importedFrom} <b>{FORMAT_NAME[codec.format]}</b>
          {texts.inspector.readOnlyUse} <b>{texts.inspector.toOak}</b> {texts.inspector.or} <b>{texts.inspector.toJson}</b> {texts.inspector.editableCopy}
        </Note>
      </Shell>
    );
  }
  if (view?.kind === 'file') {
    return (
      <Shell tag={texts.inspector.pageTag} name={view.page.name}>
        <PageFileNote page={view.page} />
      </Shell>
    );
  }
  if (!doc && loading) return <Shell tag={KIND_LABEL[kind ?? file.kind]} name={file.title || file.path} />;
  if (doc && selection.kind === 'shape') return <ShapeInspector doc={doc} ids={selection.ids} />;
  if (doc && (selection.kind === 'mixed' || selection.kind === 'several')) {
    return (
      <Shell tag={texts.common.selection} name={texts.common.elements(countOf(selection))}>
        <MixedSelection doc={doc} sel={selectionParts(selection)} tools={isVisualKind(kind)} />
      </Shell>
    );
  }
  if (isPartKind(kind)) {
    return doc ? <PartInspector doc={doc} kind={kind} fallback={file.title || file.path} /> : <InvalidCode />;
  }
  if (!isVisualKind(kind)) {
    return (
      <Shell tag={KIND_LABEL[kind ?? file.kind]} name={file.title || file.path}>
        <Note>
          {texts.inspector.noVisualEdit} <b>{texts.inspector.codePanel}</b> {texts.inspector.livePreview}
        </Note>
      </Shell>
    );
  }
  if (!doc) return <InvalidCode />;
  if (selection.kind === 'node' && selection.ids.length > 1) {
    return (
      <Shell tag={texts.common.selection} name={texts.common.elements(selection.ids.length)}>
        <MultiSelection doc={doc} ids={selection.ids} boxes={boxesOf(doc, { nodes: selection.ids, shapes: [] })} />
      </Shell>
    );
  }
  const t: Target = target && obj ? target : { kind: 'root' };
  const o = obj ?? doc;
  const key = t.kind === 'edge' ? `edge:${t.index}` : t.kind === 'root' ? 'root' : `${t.kind}:${t.id}`;
  return (
    <Shell tag={tagFor(t, kind)} name={targetName(t, o, file.path)}>
      <TargetEditor
        key={key}
        doc={doc}
        kind={kind}
        target={t}
        obj={o}
        set={fieldSetFor(kind, t.kind)}
        canNext={t.kind === 'node' && selection.kind === 'node' && selection.ids[0] === t.id}
      />
    </Shell>
  );
}

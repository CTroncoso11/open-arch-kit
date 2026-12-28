import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { edgeRole } from 'oak-format/engine/model/look/table.js';
import { findNode, graphKind } from 'oak-format/engine/model/ops.js';
import { findShape, shapeKind } from 'oak-format/engine/model/shapes.js';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { islesTexts } from '../../../../src/i18n/isles.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { isleSelectionTexts } from '../../../../src/i18n/isle-selection.ts';
import { useParsedDoc, useEditable } from '../../store/doc';
import { usePopup, usePopups, type Popup } from '../../store/popup';
import { countOf, selectionParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { NODE_PAINT } from '../inspector/fields';
import { setterFor } from '../inspector/look-target';
import { useActions } from '../shell/actions/catalog';
import type { Action, ActionId } from '../shell/actions/types';
import { useInherited, type InheritedValue } from '../styles/look';
import { PaintPicker } from '../styles/PaintPicker';
import { ActionMenu, popupClass, type MenuEntry } from '../ui/ActionMenu';
import { Checkbox } from '../ui/Checkbox';
import { Glyph } from '../ui/Glyph';
import { ActionButton, controlClass, type Surface } from '../ui/Isle';
import { NAMED_SWATCHES, SWATCH_SETS } from '../ui/palette';
import { edgeTargets, LineStyle, type EdgeTargets } from './EdgeLook';
import { activeCanvas } from './registry';
import { stackIds } from './stack-actions';

/** Which side of the bar the popups grow to. */
export type Side = 'up' | 'down';

interface FillTargets {
  nodes: readonly JsonObject[];
  shapes: readonly JsonObject[];
  edges?: EdgeTargets;
}

/** The selected elements that take a colour: nodes and connections of a graph diagram, and free shapes. */
function useFillTargets(): FillTargets {
  const doc = useParsedDoc();
  const selection = useSelection((s) => s.selection);
  if (!doc) return { nodes: [], shapes: [] };
  const { nodes, shapes, edges } = selectionParts(selection);
  const kind = graphKind(doc);
  return {
    nodes: kind ? nodes.map((id) => findNode(doc, id)).filter((n) => n !== undefined) : [],
    shapes: shapes.map((id) => findShape(doc, id)).filter((s) => s !== undefined),
    ...(kind && edges.length > 0 ? { edges: edgeTargets(doc, kind, edges) } : {}),
  };
}

const idsOf = (objs: readonly JsonObject[]): string[] => objs.map((o) => String(o.id));

/** The value that all have, or what a class gives the first when none has its own; '' marks no swatch. */
function sharedValue(objs: readonly JsonObject[], key: string, inherited: InheritedValue | undefined): string | undefined {
  const values = new Set<Json | undefined>(objs.map((o) => o[key]));
  if (values.size > 1) return '';
  const value = objs[0]?.[key] ?? inherited?.value;
  return typeof value === 'string' ? value : undefined;
}

function setStyle(ids: readonly string[], key: 'fill' | 'color', value: string | boolean | undefined, typing = false): void {
  setterFor(ids)({ [key]: value ?? null }, typing ? 'coalesce' : 'push');
}

const NODE_FILL = NODE_PAINT.find((def) => def.k === 'fill' && def.t === 'paint');

function NodeFill({ nodes }: { nodes: readonly JsonObject[] }) {
  const inherited = useInherited(nodes[0], 'node');
  if (NODE_FILL?.t !== 'paint') return null;
  return (
    <PaintPicker
      label={NODE_FILL.label}
      value={sharedValue(nodes, 'fill', inherited.fill)}
      swatches={SWATCH_SETS[NODE_FILL.swatches]}
      none={NODE_FILL.none}
      alpha
      onChange={(color, typing) => setStyle(idsOf(nodes), 'fill', color, typing)}
    />
  );
}

function ShapeColors({ shapes, label }: { shapes: readonly JsonObject[]; label: string }) {
  const first = shapes[0];
  const inherited = useInherited(first, first && shapeKind(first) === 'arrow' ? 'arrow' : 'shape');
  const filled = shapes.filter((s) => shapeKind(s) !== 'arrow');
  const usual = inherited.fill?.value === true;
  return (
    <div className="flex flex-col gap-1.5">
      <PaintPicker
        label={label}
        value={sharedValue(shapes, 'color', inherited.color)}
        swatches={NAMED_SWATCHES}
        none={inspectorTexts().shape.themeColor}
        onChange={(color, typing) => setStyle(idsOf(shapes), 'color', color, typing)}
      />
      {filled.length > 0 && (
        <Checkbox
          label={inspectorTexts().field.fill}
          checked={filled.every((s) => (s.fill === undefined ? usual : s.fill === true))}
          onChange={(on) => setStyle(idsOf(filled), 'fill', on === usual ? undefined : on)}
        />
      )}
    </div>
  );
}

function EdgeColors({ targets, label }: { targets: EdgeTargets; label: string }) {
  const { kind, refs, objs } = targets;
  const inherited = useInherited(objs[0], edgeRole(kind));
  return (
    <div className="flex flex-col gap-2.5">
      <PaintPicker
        label={label}
        value={sharedValue(objs, 'color', inherited.color)}
        swatches={NAMED_SWATCHES}
        none={inspectorTexts().field.typeColor}
        onChange={(color, typing) => setStyle(refs, 'color', color, typing)}
      />
      <LineStyle {...targets} />
    </div>
  );
}

const CENTRED = 'pointer-events-none absolute inset-y-0 left-1/2 w-[272px] max-w-[calc(100vw-24px)] -translate-x-1/2';
const ORIGIN = { up: 'bottom-left', down: 'top-left' } as const;

/** Holds a popup centred on the bar, whatever button opened it, so that it does not leave the screen. */
const PopupAnchor = ({ children }: { children: ReactNode }) => <div className={CENTRED}>{children}</div>;

function FillPopup({ side, targets }: { side: Side; targets: FillTargets }) {
  const { nodes, shapes, edges } = targets;
  const hasBoxes = nodes.length + shapes.length > 0;
  return (
    <PopupAnchor>
      <div role="group" aria-label={islesTexts().popups.fill} className={popupClass(ORIGIN[side], 'pointer-events-auto flex w-full flex-col gap-3 p-3')}>
        {nodes.length > 0 && <NodeFill nodes={nodes} />}
        {shapes.length > 0 && <ShapeColors shapes={shapes} label={nodes.length > 0 ? isleSelectionTexts().shapeColor : islesTexts().popups.fill} />}
        {edges && <EdgeColors targets={edges} label={hasBoxes ? canvasTexts().several.edgeColor : islesTexts().popups.fill} />}
      </div>
    </PopupAnchor>
  );
}

const refocus = (): void => activeCanvas()?.focus?.();

const ORDER = ['front', 'forward', 'backward', 'back'] as const;

function OrderPopup({ side, popup, label, isShort }: { side: Side; popup: Popup<HTMLDivElement>; label: string; isShort: boolean }) {
  const actions = useActions();
  const entry = (id: ActionId): Action => ({
    ...actions[id],
    run: () => {
      actions[id].run();
      refocus();
    },
  });
  const entries: MenuEntry[] = [...(isShort ? [entry('duplicate'), '|' as const] : []), ...ORDER.map(entry)];
  return (
    <PopupAnchor>
      <ActionMenu label={label} origin={ORIGIN[side]} entries={entries} onClose={popup.close} className="pointer-events-auto w-full" />
    </PopupAnchor>
  );
}

const isOurs = (): boolean => ['fill', 'order'].includes(usePopups.getState().open ?? '');

/** A popup does not outlive its bar, nor stays for another selection. */
function useCloseWithSelection(): void {
  const selection = useSelection((s) => s.selection);
  const seen = useRef(selection);
  useEffect(() => {
    if (seen.current !== selection && isOurs()) usePopups.getState().show(undefined);
    seen.current = selection;
  }, [selection]);
  useEffect(
    () => () => {
      if (isOurs()) usePopups.getState().show(undefined);
    },
    [],
  );
}

/** A mouse press does not take the keyboard from the canvas; the fields of a popup still take it. */
export const keepKeyboard = (e: MouseEvent): void => {
  if (e.target instanceof Element && e.target.closest('button')) e.preventDefault();
};

interface SelectionButtonsProps {
  surface: Surface;
  side: Side;
  /** The order of the buttons: the dock starts with the text. */
  first: readonly ('fill' | 'rename')[];
  className?: string;
  /** What follows the actions. */
  children?: ReactNode;
}

/** What can be done with the selection, the same in the bar and in the dock; who can only comment gets just that. */
export function SelectionButtons({ surface, side, first, className = '', children }: SelectionButtonsProps) {
  const actions = useActions();
  const selection = useSelection((s) => s.selection);
  const editable = useEditable();
  const targets = useFillTargets();
  const fill = usePopup('fill');
  const order = usePopup('order');
  useCloseWithSelection();

  const stacked = stackIds(selection).length > 0;
  const many = countOf(selection) > 1;
  const canFill = editable && targets.nodes.length + targets.shapes.length + (targets.edges?.refs.length ?? 0) > 0;

  // A phone has no width for all: the properties take the place of «duplicate», which goes with the order.
  const isShort = surface === 'dock';
  const orderLabel = isShort ? isleSelectionTexts().more : islesTexts().popups.order;

  const button = (id: ActionId) => <ActionButton key={id} data-bar action={actions[id]} surface={surface} />;
  const leading: Record<'fill' | 'rename', ReactNode> = {
    fill: canFill && (
      <div key="fill" ref={fill.root} className="flex">
        <ActionButton data-bar action={actions.fill} surface={surface} aria-haspopup="dialog" aria-expanded={fill.open} />
        {fill.open && <FillPopup side={side} targets={targets} />}
      </div>
    ),
    rename: !many && button('rename'),
  };

  if (!editable)
    return (
      <div className={className}>
        {button('commentOn')}
        {children}
      </div>
    );
  return (
    <div className={className}>
      {first.map((id) => leading[id])}
      {isShort ? button('props') : stacked && button('duplicate')}
      {button('stepadd')}
      {button('commentOn')}
      {stacked && (
        <div ref={order.root} className="flex">
          <button
            type="button"
            data-bar
            aria-label={orderLabel}
            data-tip={orderLabel}
            aria-haspopup="menu"
            aria-expanded={order.open}
            disabled={isShort ? actions.duplicate.disabled : actions.front.disabled}
            onClick={order.toggle}
            className={controlClass(surface, order.open)}
          >
            <Glyph name="order" />
          </button>
          {order.open && <OrderPopup side={side} popup={order} label={orderLabel} isShort={isShort} />}
        </div>
      )}
      {button('remove')}
      {children}
    </div>
  );
}

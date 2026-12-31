import { useCallback, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { hasManualPath } from '../../../../src/model/edit/route.ts';
import { edgeRef, runUiAll } from '../../commands/run';
import { useCanvas } from '../../store/canvas';
import { startComment } from '../../store/comments';
import { currentDoc, flushCollab, useDoc } from '../../store/doc';
import { type Selection, selectionParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { toolAllowed } from '../../store/tools';
import { currentInsets } from '../../store/ui';
import { ROW } from '../ui/ActionMenu';
import { Glyph, type GlyphName } from '../ui/Glyph';
import { Kbd } from '../ui/Kbd';
import { useDismissOnPress } from '../ui/usePopover';
import { deleteSelection, duplicateSelection, selectAllNodes } from './actions';
import { closeContextMenu, useContextMenu, type ContextMenu as Menu } from './context-menu';
import { openSelectedLabel } from './label-edit';
import { activeCanvas } from './registry';
import { groupChoices, groupSelection } from './shape-actions';
import { STACK_ACTIONS, stackEnabled, stackIds, stackSelection } from './stack-actions';
import { findNode } from 'oak-format/engine/model/ops.js';
import { elementFromBox, ownElementOf, takesElements } from '../elements/element-actions';
import { drawElement } from '../elements/store';
import { elementsTexts } from '../../../../src/i18n/elements.ts';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';

interface Item {
  label: string;
  glyph?: GlyphName;
  keys?: string;
  run: () => void;
}

/** Gives back to the router the selected connections that have a path of their own, all in one undo step. */
function resetPathItem(sel: Selection): Item[] {
  const manualOf = (of: Selection): number[] => {
    const doc = currentDoc();
    return doc ? selectionParts(of).edges.filter((index) => hasManualPath(doc, index)) : [];
  };
  const manual = manualOf(sel);
  if (manual.length === 0) return [];
  const { resetPath, resetPaths } = canvasTexts().contextMenu;
  const run = (): void => {
    flushCollab();
    runUiAll(manualOf(useSelection.getState().selection).map((index) => ({ name: 'edge_route', args: { id: edgeRef(index), reset: true } })), { keepSelection: true });
  };
  return [{ label: manual.length > 1 ? resetPaths : resetPath, run }];
}

/** What Shift does on a computer: adds what is under the click to the selection, or takes it out. */
function otherItem({ other }: Menu): Item[] {
  if (!other) return [];
  const { addToSelection, dropFromSelection } = canvasTexts().contextMenu;
  return [{ label: other.change === 'add' ? addToSelection : dropFromSelection, glyph: 'select', run: () => useSelection.getState().select(other.selection()) }];
}

const orderItems = (sel: Selection): Item[] =>
  STACK_ACTIONS.filter((a) => stackEnabled(a.command, sel, true)).map((a) => ({ label: a.label, glyph: a.command, keys: a.keys, run: () => void stackSelection(a.command) }));

function groupItems(sel: Selection): Item[] {
  const doc = currentDoc();
  if (!doc) return [];
  const { group, ungroup } = groupChoices(doc, sel);
  const t = canvasTexts().contextMenu;
  return [
    ...(group ? [{ label: t.group, keys: 'Ctrl G', run: () => void groupSelection(false) }] : []),
    ...(ungroup ? [{ label: t.ungroup, keys: 'Ctrl Shift G', run: () => void groupSelection(true) }] : []),
  ];
}

/** What makes an element from a box, or opens the one that it has. */
function elementItem(id: string | undefined): Item[] {
  const doc = currentDoc();
  const box = id === undefined || !doc ? undefined : findNode(doc, id);
  if (!box || id === undefined || !takesElements(doc)) return [];
  const own = ownElementOf(box);
  const { make, change } = elementsTexts().box;
  return [own ? { label: change, glyph: 'rename', run: () => drawElement(own) } : { label: make, glyph: 'build', run: () => elementFromBox(id, box) }];
}

/** What the menu offers for the selection (none: the canvas itself) and what the document allows. */
function itemsFor(menu: Menu, sel: Selection, editable: boolean, canComment: boolean): Item[] {
  const t = canvasTexts().contextMenu;
  const comment: Item[] = canComment ? [{ label: sel.kind === 'none' ? t.commentHere : t.comment, glyph: 'comment', run: () => startComment({ at: menu.at, ...(menu.on ? { on: menu.on } : {}) }) }] : [];
  if (sel.kind === 'none') {
    return [
      ...(editable ? [{ label: t.selectAll, glyph: 'select' as const, keys: 'Ctrl A', run: () => void selectAllNodes() }] : []),
      { label: t.fit, glyph: 'fit', keys: 'F', run: () => useCanvas.getState().requestFit() },
      ...comment,
    ];
  }
  const other = otherItem(menu);
  if (!editable) return [...other, ...comment];
  const remove: Item = { label: t.remove, glyph: 'remove', keys: t.removeKey, run: () => void deleteSelection() };
  const rename: Item = { label: sel.kind === 'edge' ? t.editText : t.rename, glyph: 'rename', keys: 'F2', run: () => void openSelectedLabel() };
  const duplicate: Item = { label: t.duplicate, glyph: 'duplicate', keys: 'Ctrl D', run: () => void duplicateSelection() };
  switch (sel.kind) {
    case 'edge':
      return [rename, ...other, ...resetPathItem(sel), ...comment, remove];
    case 'node':
    case 'shape':
      return [...(sel.ids.length === 1 ? [rename] : []), ...other, duplicate, ...(sel.kind === 'node' && sel.ids.length === 1 ? elementItem(sel.ids[0]) : []), ...groupItems(sel), ...orderItems(sel), ...comment, remove];
    case 'mixed':
      return [...other, duplicate, ...groupItems(sel), ...orderItems(sel), ...comment, remove];
    case 'several':
      return [...other, ...(stackIds(sel).length > 0 ? [duplicate] : []), ...groupItems(sel), ...orderItems(sel), ...resetPathItem(sel), ...comment, remove];
    case 'zone':
    case 'lane':
      return [rename, ...other, ...groupItems(sel), ...comment, remove];
  }
}

function MenuBody({ menu }: { menu: Menu }) {
  const sel = useSelection((s) => s.selection);
  const access = useDoc((s) => s.access);
  const root = useRef<HTMLDivElement>(null);
  const items = itemsFor(menu, sel, access === 'edit', toolAllowed('comment', access));
  const close = useCallback(() => closeContextMenu(), []);
  useDismissOnPress(true, root, close);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const parent = el.offsetParent;
    if (parent) {
      const { top, right, bottom, left } = currentInsets();
      el.style.maxHeight = `${parent.clientHeight - top - bottom}px`;
      const x = Math.max(left, Math.min(menu.left, parent.clientWidth - right - el.offsetWidth));
      const y = Math.max(top, Math.min(menu.top, parent.clientHeight - bottom - el.offsetHeight));
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.transformOrigin = `${menu.left - x}px ${menu.top - y}px`;
    }
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [menu]);

  const pick = (item: Item): void => {
    closeContextMenu();
    activeCanvas()?.focus?.();
    item.run();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const all = [...(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = all.findIndex((el) => el === document.activeElement);
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      closeContextMenu();
      activeCanvas()?.focus?.();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      all[(at + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
    }
  };

  if (items.length === 0) return null;
  return (
    <div
      ref={root}
      role="menu"
      aria-label={canvasTexts().contextMenu.label}
      onKeyDown={onKeyDown}
      style={{ left: menu.left, top: menu.top }}
      className="absolute z-40 flex min-w-[230px] animate-grow flex-col overflow-y-auto rounded-[18px] bg-white p-1.5 text-ink shadow-isle"
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          onClick={() => pick(item)}
          className={`${ROW} flex-none pointer-coarse:min-h-11 ${item.label === canvasTexts().contextMenu.remove ? 'text-risk' : ''}`}
        >
          <span className="flex-1">{item.label}</span>
          {item.glyph ? <Glyph name={item.glyph} className="-order-1 size-5" /> : <span aria-hidden className="-order-1 size-5 flex-none" />}
          {item.keys && <Kbd>{item.keys}</Kbd>}
        </button>
      ))}
    </div>
  );
}

/** Right click or long press on the canvas: the actions for what is under it. */
export function ContextMenu() {
  const serial = useContextMenu((s) => s.menu?.serial);
  const menu = serial === undefined ? undefined : useContextMenu.getState().menu;
  return menu ? <MenuBody key={menu.serial} menu={menu} /> : null;
}

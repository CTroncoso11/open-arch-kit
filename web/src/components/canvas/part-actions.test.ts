// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isPaletteItem } from 'oak-format/engine/model/catalog.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { addItemAt, deleteSelection, duplicateSelection, nudgeSelection, pruneSelection } from './actions';
import { addPart, partKey } from './part-actions';

setupDom();

const MAP: JsonObject = { type: 'mindmap', root: { label: 'C', children: [{ label: 'A' }, { label: 'B' }] } };
const selected = (): unknown => useSelection.getState().selection;

describe('part actions', () => {
  it('accepts part and catalog palette items', () => {
    expect(isPaletteItem({ type: 'part', key: 'node' })).toBe(true);
    expect(isPaletteItem({ type: 'part' })).toBe(false);
    expect(isPaletteItem({ type: 'shape', id: 'flow-database' })).toBe(true);
    expect(isPaletteItem({ type: 'shape', id: 'missing' })).toBe(false);
  });

  it('palette items are inserted by selection and selected, in one undo step', () => {
    openPartDoc(MAP, 'mindmap', ['root.children.1']);
    addItemAt({ type: 'part', key: 'node' }, { x: 0, y: 0 }, { kind: 'root' });
    expect(getAt(docNow(), 'root.children.1.children.0.label')).toBe('Nueva idea');
    expect(selected()).toEqual({ kind: 'node', ids: ['root.children.1.children.0'] });
    useDoc.getState().undo();
    expect(getAt(docNow(), 'root.children.1.children')).toBeUndefined();
  });

  it('delete, duplicate and keys work on paths; nudge does not apply', () => {
    openPartDoc(MAP, 'mindmap', ['root.children.0']);
    expect(nudgeSelection({ x: 8, y: 0 })).toBe(false);
    expect(duplicateSelection()).toBe(true);
    expect(selected()).toEqual({ kind: 'node', ids: ['root.children.1'] });
    expect(partKey('Tab')).toBe(true);
    expect(selected()).toEqual({ kind: 'node', ids: ['root.children.1.children.0'] });
    expect(deleteSelection()).toBe(true);
    expect(selected()).toEqual({ kind: 'none' });
    expect(getAt(docNow(), 'root.children.1.children')).toEqual([]);
  });

  it('addPart without drop runs part_add with the selection as context', () => {
    openPartDoc(MAP, 'mindmap', ['root.children.1']);
    addPart('node');
    expect(getAt(docNow(), 'root.children.1.children.0.label')).toBe('Nueva idea');
    expect(selected()).toEqual({ kind: 'node', ids: ['root.children.1.children.0'] });
    addPart('nope');
    expect(useUi.getState().toast).toMatch(/no es una clave válida/);
  });

  it('partKey is ignored when the drawing has no key handler', () => {
    openPartDoc({ type: 'sequence', participants: [{ id: 'a' }], steps: [] }, 'sequence', ['participants.0']);
    expect(partKey('Tab')).toBe(false);
  });

  it('refusing to delete keeps the document and the selection', () => {
    openPartDoc(MAP, 'mindmap', ['root']);
    const before = useDoc.getState().text;
    expect(deleteSelection()).toBe(true);
    expect(useDoc.getState().text).toBe(before);
    expect(selected()).toEqual({ kind: 'node', ids: ['root'] });
    expect(useUi.getState().toast).toBe('No se puede eliminar: el diagrama quedaría incompleto o inválido.');
  });

  it('prunes paths that no longer exist', () => {
    openPartDoc(MAP, 'mindmap', ['root.children.1', 'root.children.5']);
    pruneSelection();
    expect(selected()).toEqual({ kind: 'node', ids: ['root.children.1'] });
    useSelection.getState().select({ kind: 'node', ids: ['root.children.9'] });
    pruneSelection();
    expect(selected()).toEqual({ kind: 'none' });
  });
});

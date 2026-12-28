// @vitest-environment jsdom
import { act, render, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { islesEn } from '../../../../../src/i18n/en/isles.ts';
import { islesEs } from '../../../../../src/i18n/es/isles.ts';
import type { CloudDoc, DocRole } from '../../../api/cloud';
import { useDoc, type DocAccess } from '../../../store/doc';
import { usePopups } from '../../../store/popup';
import { useSelection } from '../../../store/selection';
import { useTools } from '../../../store/tools';
import { useUi } from '../../../store/ui';
import { useWorkspace } from '../../../store/workspace';
import { useMode } from '../../../sync/mode';
import { useSync, type SyncStatus } from '../../../sync/status';
import { liveFile, setupDom } from '../../../test/setup-dom';
import { usePlayer } from '../../canvas/player/store';
import { useCloud } from '../../cloud/state';
import { Glyph } from '../../ui/Glyph';
import { ActionsProvider, pick, useActions } from './catalog';
import type { ActionId, Actions } from './types';

setupDom();

const FLOW = '{"type":"flow","nodes":[{"id":"a"},{"id":"b"}],"edges":[{"from":"a","to":"b"}]}';
const DRAW_TOOLS: readonly ActionId[] = ['rect', 'ellipse', 'diamond', 'text', 'arrow'];
const ON_CHOSEN: readonly ActionId[] = ['fill', 'rename', 'duplicate', 'stepadd', 'commentOn', 'front', 'forward', 'backward', 'back', 'remove'];
const CLOUD_ONLY: readonly ActionId[] = ['versions', 'share', 'tokens', 'exit'];

const catalogue = () => renderHook(useActions, { wrapper: ActionsProvider }).result;
const disabled = (actions: Actions, ids: readonly ActionId[]): boolean[] => pick(actions, ids).map((a) => a.disabled ?? false);
const openFile = (access: DocAccess = 'edit'): void => {
  useWorkspace.setState({ files: [liveFile('pedidos.json', 'flow', 'json')], current: 'pedidos.json' });
  useDoc.setState({ file: 'pedidos.json', text: FLOW, access });
};
const choose = (...ids: string[]): void => useSelection.setState({ selection: { kind: 'node', ids } });

const doc = (role: DocRole): CloudDoc => ({ id: 'd1', title: 'Pedidos', format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: null, role });
const shareDoc = (status: SyncStatus = 'online', role: DocRole = 'owner'): void => {
  useMode.setState({ mode: 'local' });
  useCloud.setState({ user: { id: 'u1', name: 'Ana', kind: 'local' }, current: doc(role) });
  useSync.setState({ docId: 'd1', role, access: 'edit', status, synced: status === 'online' });
};

beforeEach(() => {
  useMode.setState({ mode: 'files' });
  useCloud.setState({ user: undefined, current: undefined, teams: [] });
  useSync.setState({ docId: undefined, role: undefined, status: 'online' });
  openFile();
});

describe('useActions', () => {
  it('falla fuera de su proveedor', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(useActions)).toThrow('ActionsProvider');
  });

  it('cada acción tiene nombre en los dos idiomas y un dibujo', () => {
    const actions = catalogue().current;
    const ids = Object.keys(islesEs.actions) as ActionId[];
    expect(Object.keys(actions).sort()).toEqual([...ids].sort());
    for (const id of ids) {
      expect(islesEs.actions[id].trim(), id).not.toBe('');
      expect(islesEn.actions[id].trim(), id).not.toBe('');
      expect(actions[id].id).toBe(id);
      const { container, unmount } = render(<Glyph name={actions[id].glyph} />);
      expect(container.querySelector('svg')?.childElementCount, id).toBeGreaterThan(0);
      unmount();
    }
  });

  it('sin nada elegido, lo de la selección está apagado y dice por qué', () => {
    const actions = catalogue().current;
    for (const action of pick(actions, ON_CHOSEN)) expect([action.id, action.disabled, action.why]).toEqual([action.id, true, islesEs.nothingChosen]);
  });

  it('con un nodo elegido, se puede usar todo lo de la selección', () => {
    choose('a');
    const actions = catalogue().current;
    expect(disabled(actions, ON_CHOSEN)).toEqual(ON_CHOSEN.map(() => false));
    expect(pick(actions, ON_CHOSEN).map((a) => a.why)).toEqual(ON_CHOSEN.map(() => undefined));
  });

  it('el orden: con dos elegidos no hay un solo nivel ni cambio de texto', () => {
    choose('a', 'b');
    const actions = catalogue().current;
    expect(disabled(actions, ['front', 'forward', 'backward', 'back'])).toEqual([false, true, true, false]);
    expect(actions.rename.disabled).toBe(true);
    expect(pick(actions, ['front', 'forward', 'backward', 'back']).map((a) => a.keys)).toEqual(['Ctrl Shift F', 'Ctrl Alt Shift F', 'Ctrl Alt Shift B', 'Ctrl Shift B']);
  });

  it('solo lectura: no se dibuja, no se comenta ni se cambia lo elegido', () => {
    openFile('view');
    choose('a');
    const actions = catalogue().current;
    const ids: ActionId[] = ['select', ...DRAW_TOOLS, 'comment', ...ON_CHOSEN, 'arrange'];
    expect(disabled(actions, ids)).toEqual(ids.map(() => true));
    expect([actions.export.disabled, actions.find.disabled]).toEqual([false, false]);
  });

  it('solo comentarios: se elige y se comenta, nada más', () => {
    openFile('comment');
    choose('a');
    const actions = catalogue().current;
    expect(disabled(actions, ['select', 'comment', 'commentOn'])).toEqual([false, false, false]);
    const off: ActionId[] = [...DRAW_TOOLS, ...ON_CHOSEN.filter((id) => id !== 'commentOn')];
    expect(disabled(actions, off)).toEqual(off.map(() => true));
  });

  it('mientras se reproduce, no se cambia el dibujo que queda detrás', () => {
    useDoc.setState({ past: ['{}'] });
    choose('a');
    const actions = catalogue();
    const edits: ActionId[] = [...ON_CHOSEN, 'undo'];
    expect(disabled(actions.current, edits)).toEqual(edits.map(() => false));
    act(() => usePlayer.getState().play('build'));
    expect(disabled(actions.current, edits)).toEqual(edits.map(() => true));
    act(() => usePlayer.getState().close());
    expect(actions.current.undo.disabled).toBe(false);
  });

  it('los colores se abren con la herramienta de elegir, que es la que tiene la barra', () => {
    choose('a');
    useTools.setState({ tool: 'arrow' });
    const actions = catalogue();
    act(() => actions.current.fill.run());
    expect(useTools.getState().tool).toBe('select');
    expect(usePopups.getState().open).toBe('fill');
    usePopups.getState().show(undefined);
  });

  it('en modo archivos, sin nube, no hay versiones, compartir, tokens ni salir', () => {
    const actions = catalogue().current;
    expect(pick(actions, CLOUD_ONLY).map((a) => a.hidden)).toEqual([true, true, true, true]);
    expect(pick(actions, ['save', 'autosave', 'newtab']).map((a) => a.hidden)).toEqual([false, false, false]);
  });

  it('un documento compartido muestra lo de la nube y esconde lo de los archivos', () => {
    shareDoc();
    const actions = catalogue().current;
    expect(pick(actions, CLOUD_ONLY).map((a) => a.hidden)).toEqual([false, false, false, false]);
    expect(pick(actions, ['save', 'autosave', 'newtab']).map((a) => a.hidden)).toEqual([true, true, true]);
  });

  it('quien solo mira no comparte', () => {
    shareDoc('online', 'view');
    expect(catalogue().current.share.hidden).toBe(true);
  });

  it('sin conexión, compartir y versiones quedan apagadas con el motivo', () => {
    shareDoc('offline');
    const actions = catalogue().current;
    for (const action of pick(actions, ['share', 'versions'])) {
      expect(action.disabled, action.id).toBe(true);
      expect(action.why, action.id).toBeTruthy();
    }
  });

  it('el tema dice cuál es y pasa por los tres', () => {
    useUi.setState({ theme: 'light' });
    const actions = catalogue();
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(actions.current.theme.value);
      act(() => actions.current.theme.run());
    }
    expect(seen).toEqual(['Claro', 'Oscuro', 'Sistema', 'Claro']);
  });

  it('las animaciones de la interfaz dicen si están y se cambian', () => {
    useUi.setState({ motion: 'full' });
    const actions = catalogue();
    expect([actions.current.motion.on, actions.current.motion.value]).toEqual([true, islesEs.values.yes]);
    act(() => actions.current.motion.run());
    expect(useUi.getState().motion).toBe('reduced');
    expect([actions.current.motion.on, actions.current.motion.value]).toEqual([false, islesEs.values.no]);
  });
});

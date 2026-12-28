// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { connectNodes } from './actions';

const { runUiSpy } = vi.hoisted(() => ({ runUiSpy: vi.fn() }));

vi.mock('../../commands/run', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../commands/run')>();
  return {
    ...actual,
    runUi: (...args: Parameters<typeof actual.runUi>) => {
      runUiSpy(...args);
      return actual.runUi(...args);
    },
  };
});

setupDom();

const edges = (): JsonObject[] => (docNow().edges as JsonObject[]) ?? [];
const FLOW: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  edges: [],
};

beforeEach(() => {
  runUiSpy.mockClear();
});

describe('connectNodes', () => {
  it('conecta con el comando connect y selecciona la conexión nueva', () => {
    openPartDoc(FLOW, 'flow');
    connectNodes('a', 'b');
    expect(runUiSpy).toHaveBeenCalledWith('connect', { from: 'a', to: 'b' }, { pin: true });
    expect(edges()).toEqual([{ from: 'a', to: 'b' }]);
    expect(useSelection.getState().selection).toEqual({ kind: 'edge', index: 0 });
  });

  it('muestra una sola notificación cuando el comando rechaza la conexión', () => {
    openPartDoc({ ...FLOW, edges: [{ from: 'a', to: 'b' }] }, 'flow');
    const notify = vi.spyOn(useUi.getState(), 'notify');
    connectNodes('a', 'b');
    expect(runUiSpy).toHaveBeenCalledWith('connect', { from: 'a', to: 'b' }, { pin: true });
    expect(edges()).toEqual([{ from: 'a', to: 'b' }]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('Esa conexión ya existe', 'bad');
    expect(useUi.getState().toast).toBe('Esa conexión ya existe');
  });
});

// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useCanvas } from '../../store/canvas';
import { useGestures } from '../../store/gestures';
import { useSelection } from '../../store/selection';
import { useMode } from '../../sync/mode';
import { setupDom } from '../../test/setup-dom';
import { Inspector } from './Inspector';
import { docNow, openPartDoc } from './parts/test-utils';

setupDom();

const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'recibir', label: 'Recibir' }, { id: 'fin', kind: 'end' }], edges: [{ from: 'recibir', to: 'fin' }] };
const BOX = { x: 10, y: 20, w: 110, h: 40 };
const labelOf = (): unknown => (docNow().nodes as JsonObject[])[0]?.label;

function openNode(mode: 'files' | 'local', boxed: boolean): void {
  useMode.setState({ mode });
  useCanvas.getState().setBoxes(boxed ? { recibir: BOX } : {}, {});
  openPartDoc(FLOW, 'flow');
  useSelection.getState().select({ kind: 'node', ids: ['recibir'] });
  render(<Inspector />);
}

afterEach(() => {
  useGestures.getState().reset();
  useGestures.getState().setDraft(undefined);
  useCanvas.getState().setBoxes({}, {});
});

describe('Inspector · texto de un nodo', () => {
  it('en archivos no escribe por tecla: el resto lo ve como borrador y se guarda al salir', async () => {
    openNode('files', true);
    const field = screen.getByLabelText('Texto');
    await userEvent.clear(field);
    await userEvent.type(field, 'Hola');
    expect(labelOf()).toBe('Recibir');
    expect(useGestures.getState().draft).toMatchObject({ box: BOX, value: 'Hola' });
    await userEvent.tab();
    expect(labelOf()).toBe('Hola');
    expect(useGestures.getState().draft).toBeUndefined();
  });

  it('Esc deja el texto como estaba', async () => {
    openNode('files', true);
    const field = screen.getByLabelText('Texto');
    await userEvent.type(field, 'X{Escape}');
    expect(labelOf()).toBe('Recibir');
  });

  it('en modo colaborativo sigue escribiendo por tecla', async () => {
    openNode('local', true);
    await userEvent.type(screen.getByLabelText('Texto'), '!');
    expect(labelOf()).toBe('Recibir!');
  });

  it('sin caja en el lienzo para mostrarlo, escribe por tecla', async () => {
    openNode('files', false);
    await userEvent.type(screen.getByLabelText('Texto'), '!');
    expect(labelOf()).toBe('Recibir!');
  });
});

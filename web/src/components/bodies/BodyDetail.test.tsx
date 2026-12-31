// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { openDatum, openedNow, press, undoSteps, write } from '../data/editor-fixture';
import { docNow } from '../inspector/parts/test-utils';
import { bodyStarts } from './commands';

setupDom();

const NESTED = '{"cliente":{"nombre":"Ana","tags":["a","b"]},"ok":true}';
const DOC: JsonObject = {
  type: 'architecture',
  format: 3,
  nodes: [{ id: 'a' }, { id: 'b' }],
  edges: [{ from: 'a', to: 'b', body: 'pedido' }],
  bodies: { pedido: { format: 'json', text: '{"id":1}' }, otro: { format: 'json', text: '{"id":5}' }, nuevo: { format: 'json', text: bodyStarts().json }, hondo: { format: 'json', type: 'application/problem+json', text: NESTED }, roto: { format: 'json', type: 'application/json', text: '<a>1</a>' } },
};
const turnTo = (format: string): Promise<void> => userEvent.selectOptions(screen.getByLabelText('Formato'), format);
const open = (name = 'pedido'): void => openDatum(DOC, { kind: 'body', name, level: 'file' });
const body = (name: string) => getAt(docNow(), `bodies.${name}`);

describe('a body', () => {
  it('is edited through the command', async () => {
    open();
    await press('Editar');
    fireEvent.change(screen.getByRole('textbox', { name: 'Texto del cuerpo' }), { target: { value: '{"id":2}' } });
    await press('Guardar');
    expect(body('pedido')).toMatchObject({ text: '{"id":2}' });
  });

  it('is compared with another one', async () => {
    open();
    await userEvent.selectOptions(screen.getByLabelText('Comparar con'), 'otro');
    await userEvent.click(screen.getByRole('tab', { name: 'Cambios' }));
    expect(screen.getByRole('tabpanel').textContent).toContain('5');
  });

  it('changes of name where it is in use', async () => {
    open();
    await write('Nombre', 'Mi Cobro');
    expect(openedNow()).toBe('body file mi-cobro');
    expect(getAt(docNow(), 'edges.0.body')).toBe('mi-cobro');
    expect(undoSteps()).toBe(1);
    await write('Nombre', 'otro');
    expect(openedNow()).toBe('body file mi-cobro');
  });

  it('that nobody wrote starts again in the new format', async () => {
    open('nuevo');
    await userEvent.selectOptions(screen.getByLabelText('Formato'), 'sql');
    expect(body('nuevo')).toEqual({ format: 'sql', text: bodyStarts().sql });
  });

  it('goes to the new format when it can be read, and else keeps its text', async () => {
    open();
    await userEvent.selectOptions(screen.getByLabelText('Formato'), 'yaml');
    expect(body('pedido')).toMatchObject({ format: 'yaml', text: expect.stringMatching(/^id: 1\s*$/) });
  });

  it('has its first text again when it goes back to its first format', async () => {
    open('hondo');
    const first = body('hondo');
    for (const format of ['csv', 'form', 'xml', 'text', 'json']) await turnTo(format);
    expect(body('hondo')).toEqual(first);
    expect(undoSteps()).toBe(5);
  });

  it('keeps what the person wrote in another format', async () => {
    open('hondo');
    await turnTo('yaml');
    await press('Editar');
    fireEvent.change(screen.getByRole('textbox', { name: 'Texto del cuerpo' }), { target: { value: 'id: 9' } });
    await press('Guardar');
    await turnTo('json');
    expect(body('hondo')).toEqual({ format: 'json', text: '{\n  "id": 9\n}' });
  });

  it('starts from what an undo brought back', async () => {
    open('hondo');
    await turnTo('yaml');
    act(() => useDoc.getState().undo());
    await turnTo('csv');
    await turnTo('json');
    expect(body('hondo')).toMatchObject({ text: NESTED });
  });

  it('says that it lost its levels, with a button to undo it until something else changes', async () => {
    open('hondo');
    await turnTo('yaml');
    expect(useUi.getState().toast).toBeUndefined();
    await turnTo('csv');
    expect(useUi.getState().toast).toBe('hondo quedó plano: CSV no guarda niveles.');
    act(() => useUi.getState().toastAction?.run());
    expect(body('hondo')).toMatchObject({ format: 'yaml' });
    expect(useUi.getState().toast).toBeUndefined();
  });

  it('without levels goes to CSV without a word', async () => {
    open();
    await turnTo('csv');
    expect(useUi.getState().toast).toBeUndefined();
  });

  it('with another format than its text only changes the format', async () => {
    open('roto');
    await userEvent.selectOptions(screen.getByLabelText('Formato'), 'xml');
    expect(body('roto')).toEqual({ format: 'xml', text: '<a>1</a>' });
  });

  it('is not deleted while the diagram uses it, unless the person insists', async () => {
    open();
    await press('Quitar pedido');
    expect(body('pedido')).toBeDefined();
    expect(useUi.getState().toast).toBeUndefined();
    expect(screen.getByRole('group', { name: /en uso/ }).textContent).toContain('El cuerpo pedido está en uso en 1 lugar: a → b');
    await press('Eliminar y quitarlo de ahí');
    expect(body('pedido')).toBeUndefined();
    expect(getAt(docNow(), 'edges.0.body')).toBeUndefined();
    expect(openedNow()).toBeUndefined();
  });

  it('that nobody uses goes away at once', async () => {
    open('otro');
    await press('Quitar otro');
    expect(body('otro')).toBeUndefined();
    expect(openedNow()).toBeUndefined();
  });
});

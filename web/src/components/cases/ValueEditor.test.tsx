// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { setupDom } from '../../test/setup-dom';
import { stage } from '../canvas/canvas-fixture';
import { editedPlace } from '../canvas/player/edited-case';
import { useAnimationPanel } from '../canvas/player/store';
import { docNow } from '../inspector/parts/test-utils';
import { STEPS, undoSteps, withSteps } from './cases-fixture';
import { ValueEditor } from './ValueEditor';

setupDom();

const DOC: JsonObject = { ...withSteps(STEPS), scenarios: [{ id: 'mala', steps: [] }, { id: 'buena', steps: structuredClone(STEPS), data: { stock: 3, total: 90 }, seen: { stock: { on: 'api' } } }] };
const caseNow = (): JsonObject => (docNow().scenarios as JsonObject[])[1] ?? {};

const { format: _, ...PAGE } = DOC;
const ROWS: JsonObject = { ...PAGE, nodes: [{ id: 'web', title: 'Tienda' }, { id: 'api', title: 'API', endpoints: [{ id: 'crear', method: 'POST', path: '/pedidos' }] }, { id: 'db', title: 'Base' }] };

function open(name = 'stock', locked = false, doc = DOC): { onKey: ReturnType<typeof vi.fn>; onRemoved: ReturnType<typeof vi.fn> } {
  stage(structuredClone(doc));
  const [onKey, onRemoved] = [vi.fn(), vi.fn()];
  render(<ValueEditor caseId="buena" name={name} locked={locked} onKey={onKey} onRemoved={onRemoved} />);
  return { onKey, onRemoved };
}

describe('the editor of a value whose case is not open', () => {
  it('changes the case and its steps, and never those of the animation; each edit is one undo step', async () => {
    const { onRemoved } = open();
    const before = docNow().animate;
    await userEvent.selectOptions(screen.getByLabelText('Cambia'), 'Paso 1');
    expect(JSON.stringify(caseNow().steps)).toContain('"then":[{"do":"value","data":"stock","to":2}]');
    await userEvent.selectOptions(screen.getByLabelText('Se ve en'), 'Base');
    expect(caseNow().seen).toEqual({ stock: { on: 'db' } });
    const becomes = screen.getByLabelText('Pasa a');
    await userEvent.clear(becomes);
    await userEvent.type(becomes, 'agotado{Enter}');
    expect(JSON.stringify(caseNow().steps)).toContain('"to":"agotado"');
    expect(docNow().animate).toEqual(before);
    expect(undoSteps()).toBe(3);
    await userEvent.click(screen.getByRole('button', { name: 'Quitar stock' }));
    expect(caseNow().data).toEqual({ stock: 3, total: 90 });
    expect(screen.getByRole('group', { name: /en uso/ }).textContent).toContain('El valor stock está en uso en 1 lugar: paso 1 de «buena»');
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar y quitarlo de ahí' }));
    expect(caseNow()).toEqual({ id: 'buena', steps: STEPS, data: { total: 90 } });
    expect(onRemoved).toHaveBeenCalledOnce();
  });

  it.each<[string, JsonObject]>([
    ['a file', { ...ROWS, format: 3 }],
    ['a page', { type: 'pages', format: 3, pages: [{ id: 'una', name: 'Una', diagram: ROWS }] }],
  ])('offers the endpoints of the boxes with their names in %s', async (_, doc) => {
    open('stock', false, doc);
    const place = screen.getByLabelText<HTMLSelectElement>('Se ve en');
    expect([...place.options].map(({ label }) => label)).toEqual(['Sin lugar', 'El paquete', 'Tienda', 'API', 'Base', 'API: POST /pedidos']);
    await userEvent.selectOptions(place, 'API: POST /pedidos');
    expect(caseNow().seen).toEqual({ stock: { on: 'api.crear' } });
    expect(place.selectedOptions[0]?.label).toBe('API: POST /pedidos');
  });

  it('goes away at once when no step changes it', async () => {
    const { onRemoved } = open('total');
    await userEvent.click(screen.getByRole('button', { name: 'Quitar total' }));
    expect(caseNow().data).toEqual({ stock: 3 });
    expect(onRemoved).toHaveBeenCalledOnce();
  });

  it('says its new key after a new name', async () => {
    const { onKey } = open();
    await userEvent.type(screen.getByLabelText('Nombre'), 's{Enter}');
    expect(caseNow().data).toEqual({ stocks: 3, total: 90 });
    expect(onKey).toHaveBeenCalledWith({ kind: 'value', caseId: 'buena', name: 'stocks' });
  });

  it('opens its case', async () => {
    open();
    await userEvent.click(screen.getByRole('button', { name: 'Abrir el caso' }));
    expect(editedPlace()).toEqual({ kind: 'case', id: 'buena' });
    expect(useAnimationPanel.getState()).toMatchObject({ open: true, tab: 'cases' });
    expect(screen.queryByRole('button', { name: 'Abrir el caso' })).toBeNull();
  });

  it('only shows a file that cannot be changed, and nothing of a value that is gone', () => {
    open('stock', true);
    expect(screen.getByLabelText('Nombre').matches(':disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Quitar stock' })).toBeNull();
    expect(screen.queryByLabelText('Nombre')).toBeTruthy();
    render(<ValueEditor caseId="buena" name="nada" locked={false} onKey={vi.fn()} onRemoved={vi.fn()} />);
    expect(screen.getAllByLabelText('Nombre')).toHaveLength(1);
  });
});

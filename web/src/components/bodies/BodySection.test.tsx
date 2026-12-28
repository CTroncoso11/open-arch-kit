// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { Inspector } from '../inspector/Inspector';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { useDataPanel } from '../data/store';

setupDom();

const BODIES: JsonObject = { pedido: { format: 'json', text: '{"id": 7}' }, ok: { format: 'json', text: '{"ok": true}' } };
const SEQUENCE: JsonObject = {
  type: 'sequence',
  format: 3,
  bodies: BODIES,
  participants: [{ id: 'web' }, { id: 'api' }],
  steps: [{ from: 'web', to: 'api', label: 'pagar' }, { block: 'loop', label: 'cada 5 s', steps: [{ from: 'api', to: 'web', body: 'ok' }] }],
};
const SERVICES: JsonObject = {
  type: 'architecture',
  format: 3,
  bodies: BODIES,
  nodes: [{ id: 'api', title: 'API', endpoints: [{ id: 'crear', method: 'POST', path: '/pedidos', body: 'pedido' }] }, { id: 'web', title: 'Web' }],
  edges: [{ from: 'web', to: 'api' }],
};

describe('the body that a piece carries', () => {
  it('a message gets a body, shows it and lets it go', async () => {
    openPartDoc(SEQUENCE, 'sequence', ['steps.0']);
    render(<Inspector />);
    await userEvent.selectOptions(screen.getByLabelText('Cuerpo'), 'pedido');
    expect(getAt(docNow(), 'steps.0.body')).toBe('pedido');
    expect(screen.getByText('7')).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Cuerpo'), '');
    expect(getAt(docNow(), 'steps.0')).toEqual({ from: 'web', to: 'api', label: 'pagar' });
  });

  it('also a message inside a block', async () => {
    openPartDoc(SEQUENCE, 'sequence', ['steps.1.steps.0']);
    render(<Inspector />);
    await userEvent.selectOptions(screen.getByLabelText('Cuerpo'), 'pedido');
    expect(getAt(docNow(), 'steps.1.steps.0.body')).toBe('pedido');
  });

  it('a service shows the body of each endpoint, and a connection takes one', async () => {
    openPartDoc(SERVICES, 'architecture', ['api']);
    const { unmount } = render(<Inspector />);
    await userEvent.click(await screen.findByRole('button', { name: /^POST \/pedidos/ }));
    await userEvent.selectOptions(screen.getByLabelText('Cuerpo'), 'ok');
    expect(getAt(docNow(), 'nodes.0.endpoints.0.body')).toBe('ok');
    unmount();
    useSelection.getState().select({ kind: 'edge', index: 0 });
    render(<Inspector />);
    await userEvent.selectOptions(screen.getByLabelText('Cuerpo'), 'pedido');
    expect(getAt(docNow(), 'edges.0.body')).toBe('pedido');
    await userEvent.click(screen.getByRole('button', { name: 'Ver los cuerpos' }));
    expect(useDataPanel.getState()).toMatchObject({ open: true, kind: 'body' });
  });
});

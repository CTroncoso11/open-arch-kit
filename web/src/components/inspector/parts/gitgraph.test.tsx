// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { setupDom } from '../../../test/setup-dom';
import { Inspector } from '../Inspector';
import { docNow, openPartDoc } from './test-utils';

setupDom();

const GIT: JsonObject = {
  type: 'gitgraph',
  title: 'Releases',
  mainBranch: 'main',
  actions: [
    { do: 'commit', id: 'a1', message: 'Base' },
    { do: 'branch', name: 'develop' },
    { do: 'commit', message: 'CI' },
    { do: 'checkout', name: 'main' },
    { do: 'commit', message: 'Hotfix' },
    { do: 'merge', name: 'develop' },
  ],
};

describe('Inspector · git', () => {
  it('edita el mensaje y la etiqueta del commit seleccionado', async () => {
    openPartDoc(GIT, 'gitgraph', ['actions.0']);
    render(<Inspector />);
    expect(screen.getAllByText('Commit').length).toBeGreaterThan(0);
    const message = screen.getByLabelText('Mensaje');
    await userEvent.clear(message);
    await userEvent.type(message, 'Inicio');
    expect(getAt(docNow(), 'actions.0.message')).toBe('Inicio');
    await userEvent.type(screen.getByLabelText('Etiqueta (tag)'), 'v1.0.0');
    expect(getAt(docNow(), 'actions.0.tag')).toBe('v1.0.0');
  });

  it('renombra la rama seleccionada y actualiza sus referencias', async () => {
    openPartDoc(GIT, 'gitgraph', ['actions.1']);
    render(<Inspector />);
    expect(screen.getByText('Rama')).toBeTruthy();
    const input = screen.getByLabelText('Nombre');
    await userEvent.clear(input);
    await userEvent.type(input, 'dev');
    await userEvent.tab();
    expect(getAt(docNow(), 'actions.1.name')).toBe('dev');
    expect(getAt(docNow(), 'actions.5.name')).toBe('dev');
  });

  it('sin selección muestra los campos del diagrama', () => {
    openPartDoc(GIT, 'gitgraph');
    render(<Inspector />);
    expect(screen.getByLabelText('Rama principal')).toBeTruthy();
  });
});

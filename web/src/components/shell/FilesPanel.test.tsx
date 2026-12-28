// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LiveFile } from '../../api/schemas';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { EMPTY_VOCAB, liveFile, setupDom, stubFetch } from '../../test/setup-dom';
import { FilesPanel } from './FilesPanel';

setupDom();

const FILES: LiveFile[] = [
  liveFile('specs/pedidos.json', 'flow', 'json', 'Pedidos'),
  liveFile('specs/plataforma.oak', 'architecture', 'oak', 'Plataforma'),
  liveFile('legado/login.mmd', 'sequence', 'mermaid', 'Login'),
  liveFile('legado/modelo.d2', 'er', 'd2', 'Modelo'),
  liveFile('legado/contexto.dsl', 'class', 'structurizr', 'Contexto'),
];

const fileList = () => within(screen.getByRole('navigation', { name: 'Lista de archivos' }));

const badgesOf = (title: string) => {
  const link = within(fileList().getByRole('link', { name: new RegExp(`^${title}`) }));
  return { link, badge: (text: string) => link.getByText(text, { selector: 'span' }) };
};

const headingOf = (title: string): HTMLElement | null => screen.queryByRole('heading', { name: title, hidden: true });

async function dialogTitled(title: string): Promise<HTMLDialogElement> {
  const dialog = (await screen.findByRole('heading', { name: title, hidden: true }, { timeout: 5000 })).closest('dialog');
  if (!dialog) throw new Error(`Sin diálogo para «${title}»`);
  return dialog;
}

beforeEach(() => {
  stubFetch(() => new Response('inesperado', { status: 500 }));
  useWorkspace.setState({ vocab: EMPTY_VOCAB });
});

describe('FilesPanel', () => {
  it('muestra insignia de formato y tipo de cada archivo', () => {
    useWorkspace.setState({ files: FILES });
    render(<FilesPanel />);
    const rows: readonly (readonly [string, string, string])[] = [
      ['Pedidos', 'JSON', 'flujo'],
      ['Plataforma', 'OAK', 'arquitectura'],
      ['Login', 'MMD', 'secuencia'],
      ['Modelo', 'D2', 'entidad-relación'],
      ['Contexto', 'DSL', 'clases'],
    ];
    for (const [title, format, kind] of rows) {
      const { badge } = badgesOf(title);
      expect(badge(format)).toBeTruthy();
      expect(badge(kind)).toBeTruthy();
    }
  });

  it('vuelve al inicio y se cierra', async () => {
    useWorkspace.setState({ files: FILES, current: 'specs/pedidos.json' });
    useUi.setState({ filesOpen: true });
    render(<FilesPanel />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Inicio' }));
    expect(useWorkspace.getState().current).toBeUndefined();
    expect(useUi.getState().filesOpen).toBe(false);
  });

  it('solo los formatos importados se marcan como solo lectura', () => {
    useWorkspace.setState({ files: FILES });
    render(<FilesPanel />);
    expect(badgesOf('Pedidos').badge('JSON').title).toBe('Formato JSON');
    expect(badgesOf('Plataforma').badge('OAK').title).toBe('Formato .oak');
    expect(badgesOf('Login').badge('MMD').title).toBe('Formato Mermaid (solo lectura)');
    expect(badgesOf('Modelo').badge('D2').title).toBe('Formato D2 (solo lectura)');
    expect(badgesOf('Contexto').badge('DSL').title).toBe('Formato Structurizr (solo lectura)');
  });

  it('marca el archivo actual', () => {
    useWorkspace.setState({ files: FILES, current: 'specs/plataforma.oak' });
    render(<FilesPanel />);
    expect(fileList().getByRole('link', { current: 'page' }).textContent).toContain('Plataforma');
  });

  it('el filtro busca por ruta y título', async () => {
    const user = userEvent.setup();
    useWorkspace.setState({ files: FILES });
    render(<FilesPanel />);
    const filter = screen.getByRole('searchbox', { name: 'Filtrar archivos' });

    await user.type(filter, 'LEGADO/');
    expect(fileList().getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#legado%2Flogin.mmd', '#legado%2Fmodelo.d2', '#legado%2Fcontexto.dsl']);

    await user.clear(filter);
    await user.type(filter, 'pedidos');
    expect(fileList().getAllByRole('link')).toHaveLength(1);

    await user.clear(filter);
    await user.type(filter, 'zzz');
    expect(fileList().queryAllByRole('link')).toHaveLength(0);
    expect(fileList().getByText('Sin resultados para «zzz».')).toBeTruthy();
  });

  it('sin archivos explica qué extensiones se aceptan', () => {
    render(<FilesPanel />);
    expect(fileList().getByText(/\.json, \.oak, \.mmd/).textContent).toContain('Crea uno con «Nuevo» o usa «Importar…».');
  });

  it('Importar… abre el diálogo de importación y Nuevo el de creación, cargados recién al abrirlos', async () => {
    const user = userEvent.setup();
    render(<FilesPanel />);
    expect(headingOf('Importar diagrama')).toBeNull();
    expect(headingOf('Nuevo diagrama')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Importar…' }));
    const importDialog = await dialogTitled('Importar diagrama');
    expect(importDialog.hasAttribute('open')).toBe(true);
    expect(headingOf('Nuevo diagrama')).toBeNull();

    await user.click(within(importDialog).getByRole('button', { name: 'Cancelar' }));
    expect(importDialog.hasAttribute('open')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Nuevo' }));
    expect((await dialogTitled('Nuevo diagrama')).hasAttribute('open')).toBe(true);
    expect(importDialog.hasAttribute('open')).toBe(false);
  });

  it('no incluye la paleta y conserva el filtro, Nuevo e Importar', () => {
    useWorkspace.setState({ files: FILES });
    render(<FilesPanel />);
    expect(screen.queryByRole('region', { name: 'Paleta' })).toBeNull();
    expect(screen.getByRole('searchbox', { name: 'Filtrar archivos' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Nuevo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Importar…' })).toBeTruthy();
  });

  it('cierra el panel de archivos al elegir un archivo', async () => {
    useUi.setState({ filesOpen: true });
    useWorkspace.setState({ files: FILES, current: 'specs/pedidos.json' });
    const user = userEvent.setup();
    render(<FilesPanel />);
    await user.click(fileList().getByRole('link', { name: /Pedidos/ }));
    expect(useUi.getState().filesOpen).toBe(false);
  });
});

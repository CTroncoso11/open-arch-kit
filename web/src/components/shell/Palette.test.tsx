// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { PALETTE_MIME } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { useCanvasKeys } from '../../hooks/useCanvasKeys';
import { useShortcuts } from '../../hooks/useShortcuts';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { stage } from '../canvas/canvas-fixture';
import { setActiveCanvas, type CanvasHandle } from '../canvas/registry';
import { Palette } from './Palette';

const added = vi.hoisted(() => [] as import('../../../../src/model/index.ts').PaletteItem[]);

vi.mock('../canvas/actions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../canvas/actions')>();
  return {
    ...actual,
    addAtCenter: (item: import('../../../../src/model/index.ts').PaletteItem) => {
      added.push(item);
      actual.addAtCenter(item);
    },
  };
});

setupDom();

beforeEach(() => {
  added.length = 0;
});

afterEach(() => {
  setActiveCanvas(undefined);
});

const MAP: JsonObject = { type: 'mindmap', root: { label: 'C', children: [{ label: 'A' }] } };

const DOCS: Record<'flow' | 'architecture' | 'class' | 'state', JsonObject> = {
  flow: { type: 'flow', nodes: [], edges: [] },
  architecture: { type: 'architecture', nodes: [], edges: [] },
  class: { type: 'class', classes: [], relations: [] },
  state: { type: 'state', states: [], transitions: [] },
};

const vocab = (tech: { key: string; title: string; category: string }[]) => ({ tech, icons: [], enums: {} });

describe('Palette · tipos por partes', () => {
  it('lista los elementos del tipo y los agrega junto a la selección', async () => {
    openPartDoc(MAP, 'mindmap', ['root.children.0']);
    render(<Palette />);
    expect(screen.getByRole('button', { name: 'Formas básicas' }).getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Idea' }));
    expect(added.at(-1)).toEqual({ type: 'part', key: 'node' });
    expect(getAt(docNow(), 'root.children.0.children.0.label')).toBe('Nueva idea');
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['root.children.0.children.0'] });
  });

  it('filtra por texto', async () => {
    openPartDoc(MAP, 'mindmap');
    render(<Palette />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar en la paleta' }), 'zzz');
    expect(screen.getByText('Sin resultados para «zzz».')).toBeTruthy();
  });

  it('filtra las fichas ignorando acentos y mayúsculas', async () => {
    openPartDoc({ type: 'chart', kind: 'bar', categories: [], series: [] }, 'chart');
    render(<Palette />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar en la paleta' }), 'CATEGORIA');
    expect(screen.getByRole('button', { name: 'Categoría' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Serie' })).toBeNull();
  });
});

describe('Palette · catálogo', () => {
  it.each([
    ['flow', ['Esenciales', 'Diagrama de flujo', 'UML · actividad', 'Tecnologías']],
    ['architecture', ['Esenciales', 'C4', 'Tecnologías']],
    ['class', ['UML · estructura']],
    ['state', ['UML · estados']],
  ] as const)('ordena las secciones de %s', (kind, labels) => {
    openPartDoc(DOCS[kind], kind);
    useWorkspace.setState({ vocab: vocab([{ key: 'redis', title: 'Redis', category: 'Datos' }]) });
    render(<Palette />);
    const text = screen.getByRole('region', { name: 'Paleta' }).textContent ?? '';
    const positions = labels.map((label) => text.indexOf(label));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    if (kind === 'class' || kind === 'state') expect(text).not.toContain('Esenciales');
  });

  it('busca formas y tecnologías por texto', async () => {
    openPartDoc(DOCS.flow, 'flow');
    useWorkspace.setState({ vocab: vocab([{ key: 'cilindro-db', title: 'Cilindro', category: 'Datos' }]) });
    render(<Palette />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar en la paleta' }), 'cilindro');
    expect(screen.getByRole('button', { name: 'Base de datos' })).toBeTruthy();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Cilindro' })).toHaveLength(2));
  });

  it('filtra formas y tecnologías al escribir, sin distinguir acentos, y muestra Sin resultados', async () => {
    openPartDoc(DOCS.flow, 'flow');
    useWorkspace.setState({
      vocab: vocab([
        { key: 'bases', title: 'Bases de datos', category: 'Datos' },
        { key: 'mensajeria', title: 'Mensajería', category: 'Datos' },
      ]),
    });
    render(<Palette />);
    const search = screen.getByRole('searchbox', { name: 'Buscar en la paleta' });
    await userEvent.type(search, 'base de datos');
    expect(screen.getByRole('button', { name: 'Base de datos' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bases de datos' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Proceso' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mensajería' })).toBeNull();

    await userEvent.clear(search);
    await userEvent.type(search, 'mensajeria');
    expect(screen.getByRole('button', { name: 'Mensajería' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bases de datos' })).toBeNull();

    await userEvent.clear(search);
    await userEvent.type(search, 'visualizacion');
    expect(screen.getByRole('button', { name: 'Visualización' })).toBeTruthy();

    await userEvent.clear(search);
    await userEvent.type(search, 'zzz');
    expect(screen.getByText('Sin resultados para «zzz».')).toBeTruthy();
  });

  it('no repite Inicio ni Fin en Esenciales de flujo y conserva Nota y Caja vacía', () => {
    openPartDoc(DOCS.flow, 'flow');
    render(<Palette />);
    const basic = screen.getByRole('region', { name: /^Esenciales/ });
    expect(within(basic).getByRole('button', { name: 'Nota' })).toBeTruthy();
    expect(within(basic).getByRole('button', { name: 'Caja vacía' })).toBeTruthy();
    expect(within(basic).queryByRole('button', { name: 'Inicio' })).toBeNull();
    expect(within(basic).queryByRole('button', { name: 'Fin' })).toBeNull();
    const flowchart = screen.getByRole('region', { name: /^Diagrama de flujo/ });
    const terminator = within(flowchart).getByRole('button', { name: 'Terminador (Inicio/Fin)' });
    expect(terminator.title).toBe('Terminador (Inicio/Fin)');
    expect(terminator.getAttribute('aria-label')).toBe('Terminador (Inicio/Fin)');
  });

  it('el teclado global no le quita el foco ni intercepta la búsqueda', async () => {
    openPartDoc(DOCS.flow, 'flow');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const handle: CanvasHandle = {
      svg: () => svg,
      centerPoint: () => undefined,
      cancelGesture: () => false,
      reveal: () => undefined,
    };
    setActiveCanvas(handle);
    useTools.getState().setTool('select');
    function PaletteWithKeys() {
      useShortcuts();
      useCanvasKeys();
      return <Palette />;
    }
    render(<PaletteWithKeys />);
    const search = screen.getByRole('searchbox', { name: 'Buscar en la paleta' });
    await userEvent.click(search);
    await userEvent.type(search, 'base de datos');
    expect(search).toHaveProperty('value', 'base de datos');
    expect(document.activeElement).toBe(search);
    expect(useTools.getState().tool).toBe('select');
    expect(screen.getByRole('button', { name: 'Base de datos' })).toBeTruthy();
  });

  it('una búsqueda abre las secciones con coincidencias sin cambiar su estado guardado', async () => {
    openPartDoc(DOCS.flow, 'flow');
    useWorkspace.setState({ vocab: vocab([{ key: 'redis', title: 'Redis', category: 'Datos' }]) });
    const user = userEvent.setup();
    render(<Palette />);
    const basic = screen.getByRole('button', { name: /^Esenciales/ });
    expect(basic.getAttribute('aria-expanded')).toBe('true');
    await user.click(basic);
    expect(basic.getAttribute('aria-expanded')).toBe('false');
    expect(useUi.getState().paletteOpen['shapes:basic']).toBe(false);
    expect(screen.queryByRole('button', { name: 'Caja vacía' })).toBeNull();

    const techGroup = screen.getByRole('button', { name: 'Datos' });
    expect(techGroup.getAttribute('aria-expanded')).toBe('false');

    const search = screen.getByRole('searchbox', { name: 'Buscar en la paleta' });
    await user.type(search, 'caja');
    expect(screen.getByRole('button', { name: /^Esenciales/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Caja vacía' })).toBeTruthy();
    expect(useUi.getState().paletteOpen['shapes:basic']).toBe(false);

    await user.clear(search);
    await user.type(search, 'redis');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Redis' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Datos' }).getAttribute('aria-expanded')).toBe('true');
    expect(useUi.getState().paletteOpen['tech:Datos']).toBeUndefined();

    await user.keyboard('{Escape}');
    expect(search).toHaveProperty('value', '');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Redis' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Datos' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: /^Esenciales/ }).getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape limpia la búsqueda y devuelve el foco al lienzo', async () => {
    openPartDoc(DOCS.flow, 'flow');
    const focus = vi.fn();
    const handle: CanvasHandle = {
      svg: () => undefined,
      centerPoint: () => undefined,
      cancelGesture: () => false,
      reveal: () => undefined,
      focus,
    };
    setActiveCanvas(handle);
    render(<Palette />);
    const search = screen.getByRole('searchbox', { name: 'Buscar en la paleta' });
    await userEvent.type(search, 'caja');
    await userEvent.keyboard('{Escape}');
    expect(search).toHaveProperty('value', '');
    expect(document.activeElement).toBe(search);
    await userEvent.keyboard('{Escape}');
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('Enter en la búsqueda agrega la primera coincidencia', async () => {
    const st = stage();
    render(<Palette />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar en la paleta' }), 'cilindro{Enter}');
    expect(added.at(-1)).toEqual({ type: 'shape', id: 'flow-database' });
    const nodes = docNow().nodes as JsonObject[];
    expect(nodes.some((n) => n.kind === 'database')).toBe(true);
    expect(st.followed.length).toBeGreaterThan(0);
  });

  it('arrastra una ficha con PALETTE_MIME y la miniatura como imagen', () => {
    openPartDoc(DOCS.flow, 'flow');
    render(<Palette />);
    const tile = screen.getByRole('button', { name: 'Base de datos' });
    const setData = vi.fn();
    const setDragImage = vi.fn();
    fireEvent.dragStart(tile, { dataTransfer: { setData, setDragImage, effectAllowed: '' } });
    expect(setData).toHaveBeenCalledWith(PALETTE_MIME, JSON.stringify({ type: 'shape', id: 'flow-database' }));
    expect(setDragImage).toHaveBeenCalled();
  });

  it('mueve el foco con las flechas, Home y End dentro de una cuadrícula', () => {
    openPartDoc(DOCS.flow, 'flow');
    render(<Palette />);
    const flowchart = screen.getByRole('region', { name: /^Diagrama de flujo/ });
    const proceso = within(flowchart).getByRole('button', { name: 'Proceso' });
    const decision = within(flowchart).getByRole('button', { name: 'Decisión' });
    const datos = within(flowchart).getByRole('button', { name: 'Datos (E/S)' });
    const documento = within(flowchart).getByRole('button', { name: 'Documento' });
    const fork = within(flowchart).getByRole('button', { name: 'Modo paralelo' });
    expect(proceso.tabIndex).toBe(0);
    expect(decision.tabIndex).toBe(-1);

    proceso.focus();
    fireEvent.keyDown(proceso, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(decision);
    expect(decision.tabIndex).toBe(0);
    expect(proceso.tabIndex).toBe(-1);

    fireEvent.keyDown(decision, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(documento);
    fireEvent.keyDown(documento, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(datos);
    fireEvent.keyDown(datos, { key: 'Home' });
    expect(document.activeElement).toBe(proceso);
    fireEvent.keyDown(proceso, { key: 'End' });
    expect(document.activeElement).toBe(fork);
  });

  it('ArrowDown desde la búsqueda entra a la primera cuadrícula', () => {
    openPartDoc(DOCS.flow, 'flow');
    render(<Palette />);
    const search = screen.getByRole('searchbox', { name: 'Buscar en la paleta' });
    search.focus();
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    const first = document.querySelector<HTMLButtonElement>('[data-palette-grid] button');
    expect(first?.getAttribute('aria-label')).toBe('Nota');
    expect(document.activeElement).toBe(first);
  });

  it('muestra conteos, colapsa las familias no principales y no renderiza su cuerpo', async () => {
    openPartDoc(DOCS.flow, 'flow');
    render(<Palette />);
    expect(screen.getByRole('button', { name: 'Esenciales (2)' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Diagrama de flujo (31)' }).getAttribute('aria-expanded')).toBe('true');
    const activity = screen.getByRole('button', { name: 'UML · actividad (14)' });
    expect(activity.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Inicio' })).toBeNull();
    await userEvent.click(activity);
    expect(activity.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Inicio' })).toBeTruthy();
  });

  it('muestra recientes ofrecidos en el tipo, los oculta al buscar y recuerda al agregar', async () => {
    useUi.setState({ recentShapes: ['flow-database', 'c4-person'] });
    openPartDoc(DOCS.flow, 'flow');
    const { unmount } = render(<Palette />);
    const recents = screen.getByRole('region', { name: 'Recientes' });
    expect(within(recents).getByRole('button', { name: 'Base de datos' })).toBeTruthy();
    expect(within(recents).queryByRole('button', { name: 'Persona' })).toBeNull();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar en la paleta' }), 'caja');
    expect(screen.queryByRole('region', { name: 'Recientes' })).toBeNull();
    unmount();

    useUi.setState({ recentShapes: [] });
    stage();
    render(<Palette />);
    const basic = screen.getByRole('region', { name: /^Esenciales/ });
    await userEvent.click(within(basic).getByRole('button', { name: 'Nota' }));
    expect(useUi.getState().recentShapes).toEqual(['flow-note']);
  });

  it('abre Más formas, aplica familias y restablece los valores por defecto', async () => {
    openPartDoc(DOCS.flow, 'flow');
    const user = userEvent.setup();
    render(<Palette />);
    await user.click(screen.getByRole('button', { name: 'Más formas…' }));
    let dialog = screen.getByRole('dialog', { name: 'Más formas' });
    expect(within(dialog).getByLabelText('Esenciales (2)')).toBeTruthy();
    expect(within(dialog).getByLabelText('Diagrama de flujo (31)')).toBeTruthy();
    expect(within(dialog).getByLabelText('UML · actividad (14)')).toBeTruthy();
    await user.click(within(dialog).getByLabelText('Diagrama de flujo (31)'));
    await user.click(within(dialog).getByRole('button', { name: 'Aplicar' }));
    expect(useUi.getState().paletteFamilies.flow).not.toContain('flowchart');
    expect(useUi.getState().paletteFamilies.flow).toContain('basic');
    expect(screen.queryByRole('button', { name: /^Diagrama de flujo/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Más formas…' }));
    dialog = screen.getByRole('dialog', { name: 'Más formas' });
    await user.click(within(dialog).getByRole('button', { name: 'Restablecer' }));
    await user.click(within(dialog).getByRole('button', { name: 'Aplicar' }));
    expect(useUi.getState().paletteFamilies.flow).toEqual(['basic', 'general', 'arrows', 'advanced', 'flowchart', 'uml-activity']);
  });

  it('busca en familias ocultas de la paleta y marca su encabezado', async () => {
    useUi.getState().setPaletteFamilies('flow', ['basic']);
    openPartDoc(DOCS.flow, 'flow');
    render(<Palette />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar en la paleta' }), 'decisión');
    expect(screen.getByRole('button', { name: 'Decisión' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Diagrama de flujo \(1\) · oculta en la paleta/ })).toBeTruthy();
  });

  it('los tipos por partes muestran secciones de familias generales debajo de las partes', async () => {
    openPartDoc(MAP, 'mindmap');
    render(<Palette />);
    expect(screen.getByRole('button', { name: 'Formas básicas' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Más formas…' })).toBeTruthy();
  });
});

describe('Palette · the menu of options', () => {
  it('closes with a press outside and with Escape', async () => {
    openPartDoc(MAP, 'mindmap', ['root.children.0']);
    render(<Palette />);
    const options = screen.getByRole('button', { name: 'Más opciones de la paleta' });
    await userEvent.click(options);
    expect(options.getAttribute('aria-expanded')).toBe('true');
    fireEvent.pointerDown(document.body);
    expect(options.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(options);
    await userEvent.keyboard('{Escape}');
    expect(options.getAttribute('aria-expanded')).toBe('false');
  });
});

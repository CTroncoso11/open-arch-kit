// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistResult } from '../../../../src/assist/ask.ts';
import { NO_USAGE, type ImagePart } from '../../../../src/assist/chat.ts';
import { useAssistKey } from '../../hooks/useAssistKey';
import { DEFAULT_SETTINGS, useAssist, type AssistEntry, type AssistStep } from '../../store/assist';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useComments } from '../../store/comments';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import '../shell/side-panels';
import { AssistPanel } from './AssistPanel';

setupDom();

const pictures = vi.hoisted(() => ({ pictureOf: vi.fn<(file: Blob) => Promise<ImagePart>>() }));
vi.mock('./pictures', async (load) => {
  const real = await load<typeof import('./pictures')>();
  return { ...real, readPictures: (files: readonly File[], room: number) => real.readPictures(files, room, pictures.pictureOf) };
});

const flow = (nodes: readonly string[], edges: readonly [string, string][] = []): string =>
  `${JSON.stringify({ type: 'flow', nodes: nodes.map((id) => ({ id, label: id.toUpperCase() })), edges: edges.map(([from, to]) => ({ from, to })) }, null, 2)}\n`;

const BEFORE = flow(['a', 'b'], [['a', 'b']]);
const AFTER = flow(['a', 'b', 'err'], [['a', 'b'], ['a', 'err']]);
const WIPE = flow(['z']);
const FILE = 'flujo.json';
const PICTURE: ImagePart = { type: 'image', media: 'image/png', data: 'AAAA' };

const resultOf = (more: Partial<AssistResult> = {}): AssistResult => ({ text: AFTER, summary: 'Agregué el paso de error.', changed: true, errors: [], end: 'done', usage: NO_USAGE, ...more });

let nextId = 1;
const entryOf = (more: Partial<AssistEntry> = {}): AssistEntry => ({
  id: nextId++,
  dir: '',
  file: FILE,
  prompt: 'Agrega un paso de error',
  images: [],
  selection: [],
  status: 'ready',
  before: BEFORE,
  steps: [],
  said: '',
  usage: NO_USAGE,
  model: 'un-modelo',
  result: undefined,
  error: undefined,
  appliedText: undefined,
  ...more,
});
const stepsOf = (...states: AssistStep['state'][]): AssistStep[] => states.map((state, id) => ({ id, kind: 'change', state, detail: `cambio ${id + 1}` }));

function Host() {
  useAssistKey();
  return <AssistPanel />;
}

const initial = useAssist.getState();
const ask = vi.fn<typeof initial.ask>(() => Promise.resolve());

const show = (...history: AssistEntry[]): void => {
  useAssist.setState({ open: true, keys: { anthropic: 'k' }, history });
  render(<Host />);
};
const change = (id: number, more: Partial<AssistEntry>): void =>
  act(() => {
    useAssist.setState((s) => ({ history: s.history.map((e) => (e.id === id ? { ...e, ...more } : e)) }));
  });

const box = (): HTMLElement => screen.getByRole('textbox', { name: 'Pedido al asistente' });
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
/** The second press of a double one. A panel takes only the clicks that were pressed in it. */
const pressAgain = (target: HTMLElement): void => {
  fireEvent.pointerDown(target);
  fireEvent.click(target, { detail: 2 });
};

beforeEach(() => {
  sessionStorage.clear();
  ask.mockClear();
  pictures.pictureOf.mockReset().mockResolvedValue(PICTURE);
  useAssist.setState({ ...initial, open: false, history: [], keys: {}, settings: DEFAULT_SETTINGS, ask }, true);
  useDoc.setState({ file: FILE, text: BEFORE, saved: BEFORE, past: [], future: [], autosave: false });
});

describe('asking', () => {
  it('opens with Ctrl+J, says what is chosen and sends what was written', async () => {
    useAssist.setState({ keys: { anthropic: 'k' } });
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    render(<Host />);
    expect(screen.queryByRole('complementary', { name: 'Asistente IA' })).toBeNull();
    fireEvent.keyDown(window, { key: 'j', code: 'KeyJ', ctrlKey: true });
    await screen.findByRole('complementary', { name: 'Asistente IA' });
    expect(screen.getByText(/Selección: a/)).toBeTruthy();
    await userEvent.type(box(), '  Agrega un paso{Shift>}{Enter}{/Shift}y otro{Enter}');
    expect(ask).toHaveBeenCalledExactlyOnceWith('Agrega un paso\ny otro', []);
    expect(box()).toHaveProperty('value', '');
  });

  it('sends some quick actions at once, and leaves the others to be completed', async () => {
    show();
    await userEvent.click(button('Animar el flujo principal'));
    expect(ask.mock.lastCall?.[0]).toMatch(/^Anima el flujo principal/);
    await userEvent.click(button('Crear diagrama desde descripción'));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(box()).toHaveProperty('value', 'Crea un diagrama nuevo a partir de esta descripción: ');
    expect(document.activeElement).toBe(box());
  });

  it('without a model it offers to connect one and keeps what was written, and with one it does not', async () => {
    useAssist.setState({ open: true });
    render(<Host />);
    await userEvent.type(box(), 'hola{Enter}');
    expect(ask).not.toHaveBeenCalled();
    expect(useAssist.getState().connecting).toBe('editor');
    expect(box()).toHaveProperty('value', 'hola');
    act(() => useAssist.getState().connect(DEFAULT_SETTINGS, { anthropic: 'k' }));
    expect(screen.queryByRole('button', { name: 'Conectar un modelo' })).toBeNull();
  });

  it('does not ask while it works on another document, and can stop it', async () => {
    const cancel = vi.fn();
    useAssist.setState({ cancel });
    show(entryOf({ file: 'otro.json', status: 'pending' }));
    expect(screen.getByText(/trabaja en otro\.json/)).toBeTruthy();
    expect(screen.queryByText('Agrega un paso de error')).toBeNull();
    await userEvent.type(box(), 'hola{Enter}');
    expect(ask).not.toHaveBeenCalled();
    await userEvent.click(button('Detener'));
    expect(cancel).toHaveBeenCalled();
  });
});

describe('the images of a request', () => {
  const png = (name = 'a.png'): File => new File(['x'], name, { type: 'image/png' });
  const thumbs = (): HTMLElement[] => screen.queryAllByRole('img', { name: /^Imagen \d$/ });
  const choose = (files: File[]): Promise<void> => userEvent.upload(screen.getByLabelText('Agregar imágenes', { selector: 'input' }), files);

  it('adds the chosen ones, takes one away and sends the rest', async () => {
    show();
    pictures.pictureOf.mockResolvedValueOnce({ ...PICTURE, data: 'BBBB' });
    await choose([png(), png('b.png')]);
    expect(await screen.findByRole('img', { name: 'Imagen 2' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Explicar este diagrama' })).toBeNull();
    await userEvent.click(button('Quitar la imagen 1'));
    expect(thumbs()).toHaveLength(1);
    await userEvent.type(box(), 'como esta{Enter}');
    expect(ask).toHaveBeenCalledWith('como esta', [PICTURE]);
    expect(thumbs()).toHaveLength(0);
  });

  it('can send only an image, with words of the language of the editor', async () => {
    show();
    expect(button('Enviar')).toHaveProperty('disabled', true);
    await choose([png()]);
    await screen.findByRole('img', { name: 'Imagen 1' });
    await userEvent.click(button('Enviar'));
    expect(ask).toHaveBeenCalledWith('Dibuja el diagrama que muestra esta imagen.', [PICTURE]);
  });

  it('takes four at most, and says it', async () => {
    show();
    await choose([1, 2, 3, 4, 5].map((n) => png(`${n}.png`)));
    await screen.findByText('Caben 4 imágenes en un pedido.');
    expect(thumbs()).toHaveLength(4);
    expect(button('Agregar imágenes')).toHaveProperty('disabled', true);
  });

  it('says which file it could not read', async () => {
    show();
    pictures.pictureOf.mockRejectedValueOnce(new Error('EncodingError'));
    await choose([new File(['x'], 'foto.heic', { type: 'image/heic' })]);
    await screen.findByText('No se pudo leer «foto.heic». Prueba con una imagen PNG o JPG.');
    expect(thumbs()).toHaveLength(0);
  });

  it('takes the pasted ones, and leaves a pasted text to the box', async () => {
    show();
    const paste = (files: File[], text: string): boolean => fireEvent.paste(box(), { clipboardData: { files, getData: () => text } });
    expect(paste([png()], 'A1\tB1')).toBe(true);
    expect(paste([png()], '')).toBe(false);
    await screen.findByRole('img', { name: 'Imagen 1' });
    expect(thumbs()).toHaveLength(1);
  });

  it('takes the ones that fall on the panel, and nothing that is not a file', async () => {
    show();
    const panel = screen.getByRole('complementary', { name: 'Asistente IA' });
    fireEvent.dragOver(panel, { dataTransfer: { types: ['text/plain'] } });
    expect(screen.queryByText('Suelta aquí tus imágenes')).toBeNull();
    fireEvent.dragOver(panel, { dataTransfer: { types: ['Files'], dropEffect: 'none' } });
    expect(screen.getByText('Suelta aquí tus imágenes')).toBeTruthy();
    fireEvent.drop(panel, { dataTransfer: { types: ['Files'], files: [png()] } });
    expect(screen.queryByText('Suelta aquí tus imágenes')).toBeNull();
    await screen.findByRole('img', { name: 'Imagen 1' });
  });

  it('keeps them while the panel is closed', async () => {
    show();
    await choose([png()]);
    await screen.findByRole('img', { name: 'Imagen 1' });
    act(() => useAssist.getState().setOpen(false));
    act(() => useAssist.getState().setOpen(true));
    expect(thumbs()).toHaveLength(1);
  });
});

describe('while it works', () => {
  it('says each step in plain words, and then the text as it comes', () => {
    const entry = entryOf({ status: 'pending', images: [PICTURE], selection: ['a', 'a->b'] });
    show(entry);
    expect(screen.getByText('Sobre a, a->b')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Imagen 1' })).toBeTruthy();
    expect(screen.getAllByText('Pensando…').length).toBeGreaterThan(0);
    change(entry.id, { steps: [{ id: 0, kind: 'read', state: 'running' }] });
    expect(screen.getAllByText('Leyendo el diagrama').length).toBeGreaterThan(0);
    change(entry.id, { steps: [{ id: 0, kind: 'read', state: 'done', detail: '12 nodos' }], said: 'Agrego el pa' });
    expect(screen.getAllByText('Leyó el diagrama · 12 nodos').length).toBeGreaterThan(0);
    expect(screen.getByText('Agrego el pa')).toBeTruthy();
    expect(screen.queryByText('Pensando…')).toBeNull();
  });

  it('folds the first steps when there are many, and all when it ends', async () => {
    const entry = entryOf({ status: 'pending', steps: stepsOf('done', 'done', 'failed', 'done', 'done', 'running') });
    show(entry);
    const list = within(screen.getByRole('list', { name: 'Historial del asistente' }));
    expect(list.queryByText(/cambio 3/)).toBeNull();
    expect(list.getByText(/cambio 4/)).toBeTruthy();
    await userEvent.click(button('3 pasos antes'));
    expect(button('3 pasos antes').getAttribute('aria-expanded')).toBe('true');
    expect(list.getByText('Un cambio no sirvió · cambio 3')).toBeTruthy();
    await userEvent.click(button('3 pasos antes'));
    change(entry.id, { status: 'ready', result: resultOf() });
    expect(list.queryByText(/cambio \d/)).toBeNull();
    expect(button('6 pasos')).toBeTruthy();
  });

  it('has the button that stops it in the place of the one that sends', async () => {
    const cancel = vi.fn();
    useAssist.setState({ cancel });
    show(entryOf({ status: 'pending' }));
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull();
    pressAgain(button('Detener'));
    expect(cancel).not.toHaveBeenCalled();
    await userEvent.type(box(), 'lo que sigue{Enter}');
    expect(ask).not.toHaveBeenCalled();
    expect(box()).toHaveProperty('value', 'lo que sigue');
    await userEvent.click(button('Detener'));
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('stops with a quick press once something of the answer came', () => {
    const cancel = vi.fn();
    useAssist.setState({ cancel });
    const entry = entryOf({ status: 'pending' });
    show(entry);
    change(entry.id, { said: 'Pienso' });
    pressAgain(button('Detener'));
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('follows the end, unless the person went up to read', () => {
    const entry = entryOf({ status: 'pending' });
    show(entry);
    const scroller = screen.getByRole('list', { name: 'Historial del asistente' }).parentElement;
    if (!scroller) throw new Error('no list');
    let height = 500;
    Object.defineProperties(scroller, { scrollHeight: { get: () => height }, clientHeight: { get: () => 100 } });
    change(entry.id, { said: 'uno' });
    expect(scroller.scrollTop).toBe(500);
    scroller.scrollTop = 40;
    fireEvent.scroll(scroller);
    height = 700;
    change(entry.id, { said: 'uno dos' });
    expect(scroller.scrollTop).toBe(40);
    scroller.scrollTop = 590;
    fireEvent.scroll(scroller);
    height = 900;
    change(entry.id, { said: 'uno dos tres' });
    expect(scroller.scrollTop).toBe(900);
  });

  it('tells a screen reader the step and the end', () => {
    const entry = entryOf({ status: 'pending', steps: [{ id: 0, kind: 'look', state: 'running' }] });
    show(entry);
    const news = (): string[] => screen.getAllByRole('status').map((s) => s.textContent ?? '');
    expect(news()).toContain('Mirando el dibujo');
    change(entry.id, { status: 'ready', result: resultOf() });
    expect(news()).toContain('El asistente terminó.');
  });
});

describe('the answer', () => {
  it('shows what changes, and applies it as one undo step', async () => {
    show(entryOf({ result: resultOf() }));
    const summary = screen.getByRole('group', { name: 'Resumen del cambio' });
    expect(summary.textContent).toContain('ERR');
    expect(summary.textContent).toContain('a → err');
    expect(summary.textContent).toContain('1 nuevos');
    expect(screen.queryByText(/El diagrama cambió/)).toBeNull();
    await userEvent.click(button('Aplicar'));
    expect(useDoc.getState().text).toBe(AFTER);
    expect(screen.getByText('Aplicado')).toBeTruthy();
    act(() => useDoc.getState().undo());
    expect(useDoc.getState().text).toBe(BEFORE);
  });

  it('says that it goes on top of what changed since, and does not take it away', async () => {
    const apply = vi.fn(async () => true);
    useAssist.setState({ apply });
    useDoc.setState({ text: flow(['a', 'b', 'mine'], [['a', 'b']]) });
    const entry = entryOf({ result: resultOf() });
    show(entry);
    expect(screen.getByText(/se suma a lo nuevo, no lo reemplaza/)).toBeTruthy();
    await userEvent.click(button('Aplicar'));
    expect(apply).toHaveBeenCalledWith(entry.id);
  });

  it('can be undone while nothing changed after it', () => {
    useDoc.setState({ text: AFTER });
    show(entryOf({ status: 'applied', appliedText: AFTER, result: resultOf() }));
    expect(button('Deshacer')).toBeTruthy();
    act(() => useDoc.setState({ text: WIPE }));
    expect(screen.queryByRole('button', { name: 'Deshacer' })).toBeNull();
  });

  it('warns and asks again before a change that deletes most nodes', async () => {
    show(entryOf({ result: resultOf({ text: WIPE }) }));
    expect(screen.getByRole('alert').textContent).toMatch(/borra 2 de 2 piezas/);
    await userEvent.click(button('Aplicar…'));
    expect(useDoc.getState().text).toBe(BEFORE);
    await userEvent.click(button('Sí, borrar y aplicar'));
    expect(JSON.parse(useDoc.getState().text)).toEqual(JSON.parse(WIPE));
  });

  it('that is another type of diagram says so in words, without numbers that the list does not explain', async () => {
    const sequence = JSON.stringify({ type: 'sequence', participants: ['A', 'Banco', 'Caja', 'Correo', 'Bodega', 'Tienda', 'Cliente', 'Soporte'].map((label) => ({ id: label.toLowerCase(), label })), steps: [], packets: { post: {}, r201: {} }, animate: { steps: [{ ids: ['a'] }] } });
    show(entryOf({ result: resultOf({ text: sequence }) }));
    const summary = screen.getByRole('group', { name: 'Resumen del cambio' });
    expect(summary.textContent).toContain('Cambia el tipo de diagrama: de flujo a secuencia');
    expect(summary.textContent).toContain('se reemplaza por uno nuevo con 8 piezas');
    expect(summary.textContent).toMatch(/ya no estarán:.*B/);
    expect(summary.textContent).toContain('1 paso nuevo');
    expect(summary.textContent).toContain('2 paquetes de datos nuevos');
    expect(summary.textContent).not.toContain('r201');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Soporte')).toBeNull();
    await userEvent.click(button('Ver 2 más'));
    expect(screen.getByText('Soporte')).toBeTruthy();
    await userEvent.click(button('Ver los nombres'));
    expect(summary.textContent).toContain('r201');
    await userEvent.click(button('Aplicar…'));
    expect(useDoc.getState().text).toBe(BEFORE);
    await userEvent.click(button('Sí, reemplazar y aplicar'));
    expect(JSON.parse(useDoc.getState().text)).toEqual(JSON.parse(sequence));
  });

  it.each<[string, object, object, string]>([
    ['a chart of points', { type: 'chart', kind: 'scatter', points: [{ x: 1, y: 2, label: 'p' }, { x: 3, y: 2 }] }, JSON.parse(BEFORE) as object, 'Cambia el tipo de diagrama: de gráfico a flujo'],
    ['only free shapes', { type: 'flow', nodes: [], edges: [], shapes: [{ id: 's', kind: 'rect', x: 0, y: 0, width: 5, height: 5 }] }, { type: 'sequence', participants: [{ id: 'x' }], steps: [] }, 'Cambia el tipo de diagrama: de flujo a secuencia'],
    ['a chart that reads a table from now on', { type: 'chart', kind: 'bar', categories: ['Ene'], series: [{ name: 'Ventas', values: [1] }] }, { type: 'chart', kind: 'bar', data: { from: 'ventas' } }, 'El dibujo se reemplaza por otro del mismo tipo'],
  ])('that replaces what is drawn says it and asks again: %s', async (_name, was, now, words) => {
    const before = JSON.stringify({ format: 3, ...was });
    useDoc.setState({ text: before });
    show(entryOf({ before, result: resultOf({ text: JSON.stringify({ format: 3, ...now }) }) }));
    const summary = screen.getByRole('group', { name: 'Resumen del cambio' });
    expect(summary.textContent).toContain(words);
    expect(summary.textContent).toContain('El dibujo de ahora se reemplaza por uno nuevo');
    expect(summary.textContent).not.toMatch(/vacío|0 pieza/);
    await userEvent.click(button('Aplicar…'));
    expect(useDoc.getState().text).toBe(before);
    expect(button('Sí, reemplazar y aplicar')).toBeTruthy();
  });

  it('that replaces a page that is not open asks again, without a number that nobody can check', () => {
    const doc = (second: object): string => JSON.stringify({ type: 'pages', format: 3, pages: [{ id: 'p1', name: 'Uno', diagram: { type: 'flow', nodes: [{ id: 'a' }], edges: [] } }, { id: 'p2', name: 'Dos', diagram: second }] });
    const before = doc({ type: 'topic', id: 't', partitions: 2 });
    useDoc.setState({ text: before });
    show(entryOf({ before, page: 'p1', result: resultOf({ text: doc({ type: 'flow', nodes: [{ id: 'b' }], edges: [] }) }) }));
    expect(screen.getByRole('alert').textContent).toBe('Atención: este cambio quita o reemplaza un dibujo entero.');
    expect(screen.getByText('Dos (se reemplaza todo el dibujo)')).toBeTruthy();
    expect(button('Aplicar…')).toBeTruthy();
  });

  it('is put aside with one press', async () => {
    show(entryOf({ result: resultOf() }));
    await userEvent.click(button('Descartar'));
    expect(screen.getByText('Descartado')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Aplicar' })).toBeNull();
    expect(useDoc.getState().text).toBe(BEFORE);
  });

  it('to a question is only text', () => {
    show(entryOf({ result: resultOf({ text: BEFORE, changed: false, summary: 'Muestra dos pasos.' }) }));
    expect(screen.getByText('Muestra dos pasos.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Resumen del cambio' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Aplicar' })).toBeNull();
  });

  it('with errors cannot be applied', () => {
    const errors = Array.from({ length: 7 }, (_, i) => ({ line: i + 1, col: 1, endCol: 2, message: `falta ${i}`, path: '' }));
    show(entryOf({ result: resultOf({ text: '{', errors }) }));
    expect(screen.getByRole('alert').textContent).toMatch(/no es válida.*línea 1: falta 0.*2 más/);
    expect(button('Aplicar')).toHaveProperty('disabled', true);
  });

  it.each([
    ['stopped', /Lo detuviste: no está terminado/],
    ['failed', /el servicio dejó de responder/],
    ['limit', /llegó al máximo de un pedido\. Aplica lo que hizo/],
  ] as const)('that is not finished (%s) says it, and can be applied', (end, words) => {
    show(entryOf({ result: resultOf({ end }) }));
    expect(screen.getByText(words)).toBeTruthy();
    expect(button('Aplicar')).toHaveProperty('disabled', false);
  });

  it('that did nothing before the limit does not say to apply it', () => {
    show(entryOf({ result: resultOf({ end: 'limit', changed: false, text: BEFORE, summary: '' }) }));
    expect(screen.getByText(/Prueba con un pedido más pequeño/)).toBeTruthy();
  });

  it('that failed says why, and can be asked again with its images', async () => {
    show(entryOf({ status: 'error', error: 'El servicio rechazó la clave.', images: [PICTURE], steps: stepsOf('running') }));
    expect(screen.getByRole('alert').textContent).toBe('El servicio rechazó la clave.');
    await userEvent.click(button('1 paso'));
    expect(screen.getByText('Un cambio no sirvió · cambio 1')).toBeTruthy();
    await userEvent.click(button('Reintentar'));
    expect(ask).toHaveBeenCalledWith('Agrega un paso de error', [PICTURE]);
  });

  it('of another day is only text', () => {
    show(entryOf({ status: 'past', said: 'Agregué el paso de error.', outcome: 'applied' }), entryOf({ prompt: 'Otra cosa', status: 'error', error: 'x' }));
    expect(screen.getByText('Agregué el paso de error.')).toBeTruthy();
    expect(screen.getByText('Aplicado')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Deshacer' })).toBeNull();
  });
});

describe('what it takes', () => {
  it('is said for each answer and for all of them', () => {
    const usage = { ...NO_USAGE, input: 500, output: 100, cost: 0.02 };
    show(entryOf({ usage, result: resultOf() }), entryOf({ usage, result: resultOf() }));
    expect(screen.getAllByText('600 tokens · US$0,02')).toHaveLength(2);
    expect(screen.getByText(/US\$0,04/).title).toContain('Toda la conversación');
  });

  it('is not said before there is something', () => {
    show(entryOf({ result: resultOf() }));
    expect(screen.queryByText(/tokens/)).toBeNull();
  });
});

describe('AssistPanel placement', () => {
  const card = (): HTMLElement => screen.getByRole('dialog', { name: 'Asistente IA' });
  const openAt = (width: number, height = 900): void => {
    useUi.setState({ viewport: width, viewportHeight: height });
    useAssist.setState({ open: true });
    render(<Host />);
  };

  it('stands beside the rail, under the islands and over the pages and the zoom', () => {
    openAt(1440);
    expect(card().style).toMatchObject({ right: '76px', top: '76px', bottom: '84px', width: '380px' });
  });

  it('leaves the open card of the right in sight', () => {
    openAt(1440);
    act(() => useComments.getState().setOpen(true));
    expect(card().style.right).toBe('388px');
    act(() => useComments.getState().setOpen(false));
    expect(card().style.right).toBe('76px');
  });

  it('on a tablet it goes to the edge, and over the drawer when there is no width for both', () => {
    openAt(820, 1100);
    expect(card().style.right).toBe('12px');
    act(() => useUi.setState({ viewport: 660, showSide: true }));
    expect(card().style.right).toBe('12px');
  });

  it('is a sheet on a phone', () => {
    openAt(390, 664);
    expect(card().dataset.size).toBe('half');
    expect(screen.getByRole('button', { name: 'Agrandar el panel' })).toBeTruthy();
  });

  it('closes with its button and with Escape, and keeps what was being written', async () => {
    openAt(1440);
    expect(document.activeElement).toBe(box());
    await userEvent.type(box(), 'medio pedido{Escape}');
    expect(useAssist.getState().open).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => useAssist.getState().toggle());
    expect(box()).toHaveProperty('value', 'medio pedido');
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar asistente' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

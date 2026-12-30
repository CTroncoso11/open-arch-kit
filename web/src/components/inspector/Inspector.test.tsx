// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { ARCH_KIND_LABEL, CLASS_KIND_LABEL, FLOW_KIND_LABEL } from 'oak-format/engine/model/catalog.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { useCanvas } from '../../store/canvas';
import { attachCollab, detachCollab, receiveCollab, type CollabLink } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { Inspector } from './Inspector';
import { docNow, openPartDoc } from './parts/test-utils';

setupDom();

const FLOW: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'recibir', label: 'Recibir solicitud' },
    { id: 'accion', label: 'Acción' },
    { id: 'fin', kind: 'end' },
  ],
  edges: [
    { from: 'recibir', to: 'accion', label: 'sí' },
    { from: 'accion', to: 'fin', kind: 'ret' },
  ],
};

const edgeAt = (i: number): JsonObject => (docNow().edges as JsonObject[])[i] as JsonObject;
const optionLabels = (select: HTMLElement): string[] => within(select).getAllByRole('option').map((o) => o.textContent ?? '');

function openEdge(index: number): void {
  openPartDoc(FLOW, 'flow');
  useSelection.getState().select({ kind: 'edge', index });
  render(<Inspector />);
}

describe('Inspector · conexión', () => {
  it('muestra la etiqueta del nodo en Desde y Hacia y guarda el id', async () => {
    openEdge(0);
    const from = screen.getByLabelText('Desde');
    expect(optionLabels(from)).toContain('Recibir solicitud · recibir');
    expect((from as HTMLSelectElement).value).toBe('recibir');
    await userEvent.selectOptions(screen.getByLabelText('Hacia'), 'fin');
    expect(edgeAt(0).to).toBe('fin');
  });

  it('no repite opciones en el tipo de conexión y elegir el tipo por defecto borra la clave', async () => {
    openEdge(1);
    const kind = screen.getByLabelText('Tipo de conexión');
    const labels = optionLabels(kind);
    expect(labels.filter((l) => l === 'Flujo de datos')).toHaveLength(1);
    expect(new Set(labels).size).toBe(labels.length);
    await userEvent.selectOptions(kind, 'flow');
    expect(edgeAt(1).kind).toBeUndefined();
  });

  it('cambia el trazado, la línea y el grosor con botones; el valor implícito borra la clave', async () => {
    openEdge(1);
    const route = screen.getByRole('radiogroup', { name: 'Trazado' });
    await userEvent.click(within(route).getByRole('radio', { name: 'Curva' }));
    expect(edgeAt(1).route).toBe('curved');
    await userEvent.click(within(route).getByRole('radio', { name: 'Ortogonal' }));
    expect(edgeAt(1).route).toBeUndefined();
    const line = screen.getByRole('radiogroup', { name: 'Línea' });
    expect(within(line).getByRole('radio', { name: 'Guiones' }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(within(line).getByRole('radio', { name: 'Continua' }));
    expect(edgeAt(1).line).toBe('solid');
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Grosor' })).getByRole('radio', { name: 'Gruesa' }));
    expect(edgeAt(1).weight).toBe('thick');
  });

  it('elige el color de la paleta o uno libre en hexadecimal; ignora un hex inválido', async () => {
    openEdge(0);
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Color' })).getByRole('radio', { name: 'Rojo' }));
    expect(edgeAt(0).color).toBe('red');
    const hex = screen.getByLabelText('Color en hexadecimal');
    await userEvent.clear(hex);
    await userEvent.type(hex, '#7C3AED{Enter}');
    expect(edgeAt(0).color).toBe('#7c3aed');
    await userEvent.clear(hex);
    await userEvent.type(hex, 'rojo{Enter}');
    expect(edgeAt(0).color).toBe('#7c3aed');
    await userEvent.click(screen.getByRole('radio', { name: 'Color del tipo' }));
    expect(edgeAt(0).color).toBeUndefined();
  });
});

describe('Inspector · nodo', () => {
  it('no repite el tipo de acción y pinta relleno y borde libres', async () => {
    openPartDoc(FLOW, 'flow', ['accion']);
    render(<Inspector />);
    const labels = optionLabels(screen.getByLabelText('Tipo'));
    expect(labels.filter((l) => l === FLOW_KIND_LABEL.action)).toHaveLength(1);
    const fill = screen.getByRole('radiogroup', { name: 'Relleno' });
    await userEvent.click(within(fill).getByRole('radio', { name: 'Ámbar claro' }));
    expect(findNode('accion').fill).toMatch(/^#[0-9a-f]{6}$/);
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Borde' })).getByRole('radio', { name: 'Rojo' }));
    expect(findNode('accion').stroke).toBe('#b23a48');
  });

  it('bloquea y desbloquea la posición del nodo', async () => {
    openPartDoc(FLOW, 'flow', ['accion']);
    useCanvas.setState({ nodeBoxes: { recibir: { x: 0, y: 0, w: 120, h: 40 }, accion: { x: 200, y: 8, w: 120, h: 40 }, fin: { x: 400, y: 18, w: 22, h: 22 } } });
    render(<Inspector />);
    await userEvent.click(screen.getByLabelText('Bloquear posición'));
    expect((docNow().positions as JsonObject).accion).toEqual({ x: 200, y: 8, locked: true });
    expect((docNow().positions as JsonObject).recibir).toEqual({ x: 0, y: 0 });
    await userEvent.click(screen.getByLabelText('Bloquear posición'));
    expect((docNow().positions as JsonObject).accion).toEqual({ x: 200, y: 8 });
  });

  it('muestra Restablecer tamaño solo con un tamaño manual y lo quita', async () => {
    const sized: JsonObject = { ...FLOW, nodes: [{ id: 'accion', label: 'Acción', w: 200, h: 100 }] };
    openPartDoc(sized, 'flow', ['accion']);
    const { unmount } = render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer tamaño' }));
    expect(findNode('accion').w).toBeUndefined();
    expect(findNode('accion').h).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Restablecer tamaño' })).toBeNull();
    unmount();
    openPartDoc(FLOW, 'flow', ['accion']);
    render(<Inspector />);
    expect(screen.queryByRole('button', { name: 'Restablecer tamaño' })).toBeNull();
  });

  it('reconoce el ancho heredado de arquitectura para restablecer el tamaño', async () => {
    const arch: JsonObject = { type: 'architecture', title: 'Arch', nodes: [{ id: 'a', title: 'A', width: 300 }], zones: [], edges: [] };
    openPartDoc(arch, 'architecture', ['a']);
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer tamaño' }));
    const node = (docNow().nodes as JsonObject[])[0];
    expect(node?.width).toBeUndefined();
    expect(node?.w).toBeUndefined();
    expect(node?.h).toBeUndefined();
  });
});

describe('Inspector · tipos de nodo', () => {
  it('ofrece los tipos de clase con el implícito clase', async () => {
    const doc: JsonObject = { type: 'class', title: 'Clases', classes: [{ id: 'c', label: 'Clase' }], relations: [] };
    openPartDoc(doc, 'class', ['c']);
    render(<Inspector />);
    const select = screen.getByLabelText('Tipo');
    expect(optionLabels(select)).toEqual(Object.values(CLASS_KIND_LABEL));
    await userEvent.selectOptions(select, 'actor');
    expect((docNow().classes as JsonObject[])[0]?.kind).toBe('actor');
    await userEvent.selectOptions(select, 'class');
    expect((docNow().classes as JsonObject[])[0]?.kind).toBeUndefined();
  });

  it('ofrece los tipos de arquitectura con el implícito caja', async () => {
    const doc: JsonObject = { type: 'architecture', title: 'Arch', nodes: [{ id: 'a', title: 'A' }], zones: [], edges: [] };
    openPartDoc(doc, 'architecture', ['a']);
    render(<Inspector />);
    const select = screen.getByLabelText('Tipo');
    expect(optionLabels(select)).toEqual(Object.values(ARCH_KIND_LABEL));
    await userEvent.selectOptions(select, 'system');
    expect((docNow().nodes as JsonObject[])[0]?.kind).toBe('system');
    await userEvent.selectOptions(select, 'box');
    expect((docNow().nodes as JsonObject[])[0]?.kind).toBeUndefined();
  });

  it('restablece el tamaño por defecto de una forma libre', async () => {
    const doc: JsonObject = { ...FLOW, shapes: [{ id: 's1', kind: 'rect', x: 20, y: 30, width: 220, height: 120 }] };
    openPartDoc(doc, 'flow');
    useSelection.getState().select({ kind: 'shape', ids: ['s1'] });
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer tamaño' }));
    expect(findShape(docNow(), 's1')).toMatchObject({ x: 20, y: 30, width: 120, height: 60 });
  });
});

describe('Inspector · varios nodos', () => {
  it('habilita Distribuir con tres o más elementos', () => {
    openPartDoc(FLOW, 'flow', ['recibir', 'accion']);
    const { unmount } = render(<Inspector />);
    expect((screen.getByRole('button', { name: /Horizontal/ }) as HTMLButtonElement).disabled).toBe(true);
    unmount();
    openPartDoc(FLOW, 'flow', ['recibir', 'accion', 'fin']);
    render(<Inspector />);
    expect((screen.getByRole('button', { name: /Horizontal/ }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: /Vertical/ }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('Inspector · formas libres y conexiones ampliadas', () => {
  const openShape = (shape: JsonObject): void => {
    const doc: JsonObject = { ...FLOW, shapes: [shape] };
    openPartDoc(doc, 'flow');
    useSelection.getState().select({ kind: 'shape', ids: [String(shape.id)] });
    render(<Inspector />);
  };

  it('muestra los campos de forma libre según el tipo y los guarda', async () => {
    openShape({ id: 'r1', kind: 'rect', x: 0, y: 0, width: 120, height: 60, text: 'Caja' });
    expect(screen.getByLabelText('Radio de esquina')).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Línea' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Grosor' })).toBeTruthy();
    expect(screen.getByLabelText('Mantener proporción')).toBeTruthy();
    expect(screen.queryByLabelText('Extremo inicial')).toBeNull();
    expect(screen.queryByLabelText('Dirección')).toBeNull();
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Línea' })).getByRole('radio', { name: 'Guiones' }));
    expect(findShape(docNow(), 'r1')?.line).toBe('dashed');
    await userEvent.click(screen.getByLabelText('Mantener proporción'));
    expect(findShape(docNow(), 'r1')?.fixed).toBe(true);
  });

  it('ofrece extremos en flechas y dirección en flechas de bloque', async () => {
    openShape({ id: 'a1', kind: 'arrow', x: 0, y: 0, x2: 100, y2: 0, text: 'ir' });
    expect(screen.queryByLabelText('Radio de esquina')).toBeNull();
    const end = screen.getByLabelText('Extremo final');
    await userEvent.selectOptions(end, 'open');
    expect(findShape(docNow(), 'a1')?.end).toBe('open');
    const start = screen.getByLabelText('Extremo inicial');
    await userEvent.selectOptions(start, 'circle');
    expect(findShape(docNow(), 'a1')?.start).toBe('circle');
  });

  it('muestra dirección en una flecha de bloque', async () => {
    openShape({ id: 'b1', kind: 'block-arrow', x: 0, y: 0, width: 120, height: 60, direction: 'right' });
    const dir = screen.getByLabelText('Dirección');
    await userEvent.selectOptions(dir, 'down');
    expect(findShape(docNow(), 'b1')?.direction).toBe('down');
  });

  it('edita el contenido de una tabla libre (encabezado) por set_fields', async () => {
    openShape({ id: 't1', kind: 'table', x: 0, y: 0, rows: [['A']] });
    await userEvent.click(screen.getByLabelText('Encabezado'));
    expect(findShape(docNow(), 't1')?.header).toBe(true);
  });

  it('edita extremos, multiplicidades y roles de una conexión', async () => {
    openEdge(0);
    expect(screen.getByLabelText('Extremo inicial')).toBeTruthy();
    expect(screen.getByLabelText('Extremo final')).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Extremo inicial'), 'circle');
    await userEvent.selectOptions(screen.getByLabelText('Extremo final'), 'open');
    expect(edgeAt(0)).toMatchObject({ start: 'circle', end: 'open' });
    const fromCard = screen.getByLabelText('Multiplicidad origen');
    await userEvent.type(fromCard, '1');
    const fromRole = screen.getByLabelText('Rol origen');
    await userEvent.type(fromRole, 'cliente{Enter}');
    expect(edgeAt(0)).toMatchObject({ fromCard: '1', fromRole: 'cliente' });
  });

  it('ofrece los tipos de relación UML del catálogo en una relación de clase', async () => {
    const doc: JsonObject = {
      type: 'class',
      classes: [{ id: 'A', label: 'A' }, { id: 'B', label: 'B' }],
      relations: [{ from: 'A', to: 'B' }],
    };
    openPartDoc(doc, 'class');
    useSelection.getState().select({ kind: 'edge', index: 0 });
    render(<Inspector />);
    const select = screen.getByLabelText('Tipo de relación');
    const labels = optionLabels(select);
    expect(labels).toEqual(expect.arrayContaining(['Asociación', 'Uso', 'Include', 'Asociación dirigida', 'Anclaje de nota']));
    await userEvent.selectOptions(select, 'usage');
    expect((docNow().relations as JsonObject[])[0]?.kind).toBe('usage');
  });

  it('muestra la pista del conector en el inspector', () => {
    const doc: JsonObject = { type: 'flow', nodes: [{ id: 'c', kind: 'connector', label: 'A' }], edges: [] };
    openPartDoc(doc, 'flow', ['c']);
    render(<Inspector />);
    expect(screen.getByText('Usa 1 o 2 caracteres; el texto largo se corta.')).toBeTruthy();
  });
});

describe('Inspector · documento compartido', () => {
  afterEach(() => detachCollab());

  it('no dice «Código inválido» mientras el texto compartido no llegó', () => {
    openPartDoc(FLOW, 'flow');
    const link: CollabLink = { access: 'edit', online: () => true, push: () => undefined, hold: () => undefined, undo: () => undefined, redo: () => undefined };
    attachCollab('demo.json', link);
    const { rerender } = render(<Inspector />);
    expect(screen.queryByText('Código inválido')).toBeNull();
    receiveCollab(FLOW);
    rerender(<Inspector />);
    expect(screen.getByLabelText('Color de íconos')).toBeTruthy();
  });
});

describe('Inspector · diagrama', () => {
  it('no repite «Tema» en el color de íconos', () => {
    openPartDoc(FLOW, 'flow');
    render(<Inspector />);
    expect(optionLabels(screen.getByLabelText('Color de íconos')).filter((l) => l === 'Tema')).toHaveLength(1);
  });

  it('edita el título y la leyenda por diagram_settings', async () => {
    openPartDoc(FLOW, 'flow');
    render(<Inspector />);
    const title = screen.getByLabelText('Título');
    await userEvent.clear(title);
    await userEvent.type(title, 'Pagos');
    expect(docNow().title).toBe('Pagos');
    await userEvent.click(screen.getByLabelText('Mostrar leyenda'));
    expect(docNow().legend).toBe(false);
    await userEvent.selectOptions(screen.getByLabelText('Dirección'), 'down');
    expect(docNow().direction).toBe('down');
  });
});

function findNode(id: string): JsonObject {
  return (docNow().nodes as JsonObject[]).find((n) => n.id === id) as JsonObject;
}

import { describe, expect, it } from 'vitest';
import { applyChange } from 'oak-format/engine/model/data/rows.js';
import type { Dataset, RowChange } from 'oak-format/engine/model/data/types.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { publicDiagram } from './public.js';

const DIAGRAM: JsonObject = {
  type: 'architecture',
  format: 3,
  bodies: { alta: { format: 'json', text: '{"nota":"secreto-del-cuerpo"}' } },
  packets: {
    alta: { body: 'alta', fields: [{ name: 'id', value: 7 }, { name: 'codigo', value: 'oculto-1', private: true }, { name: 'token', value: 'tok_1' }] },
  },
  datasets: {
    gente: {
      columns: [{ name: 'id', type: 'number' }, { name: 'nombre', type: 'text' }, { name: 'correo', type: 'text' }],
      rows: [[1, 'Ana', 'ana@x.cl'], [2, 'Luis', 'luis@x.cl'], [3, 'Eva', 'ana@x.cl'], [4, 'Iván', null]],
    },
  },
  nodes: [{ id: 'a', title: 'A' }],
  taps: [
    {
      on: 'a',
      actions: [
        { do: 'data', packet: 'alta', fields: { codigo: 'oculto-1', token: 'tok_2', id: 8 }, then: [{ do: 'insert', data: 'gente', row: [5, 'Sol', 'sol@x.cl'] }] },
        { do: 'select', data: 'gente', where: { correo: 'ana@x.cl' } },
        { do: 'update', data: 'gente', key: 2, cells: { correo: 'nuevo@x.cl', nombre: 'Lucho' } },
      ],
    },
  ],
  scenarios: [{ id: 'x', data: { tarjeta: '4111-1111', stock: 3 }, steps: [] }],
};

describe('the diagram that travels in a page', () => {
  const out = publicDiagram(DIAGRAM);
  const written = JSON.stringify(out);

  it('has nothing private in it', () => {
    for (const secret of ['secreto-del-cuerpo', 'oculto-1', 'tok_1', 'tok_2', '@x.cl', '4111']) expect(written, secret).not.toContain(secret);
    for (const known of ['Ana', 'Lucho', '"id":8', '"stock":3']) expect(written, known).toContain(known);
  });

  it('keeps equal what was equal, so the marks and the changes are the same', () => {
    expect(out).toMatchObject({ datasets: { gente: { rows: [[1, 'Ana', expect.any(String)], [2, 'Luis', expect.any(String)], [3, 'Eva', expect.any(String)], [4, 'Iván', null]] } } });
    const { datasets, packets, taps } = JSON.parse(written) as { datasets: { gente: { rows: string[][] } }; packets: { alta: { fields: { value: string }[] } }; taps: { actions: { where?: { correo: string }; fields?: { codigo: string; token: string } }[] }[] };
    const { rows } = datasets.gente;
    expect(rows[0]?.[2]).toBe(rows[2]?.[2]);
    expect(rows[0]?.[2]).not.toBe(rows[1]?.[2]);
    expect(taps[0]?.actions[1]?.where?.correo).toBe(rows[0]?.[2]);
    expect(taps[0]?.actions[0]?.fields?.codigo).toBe(packets.alta.fields[1]?.value);
    expect(taps[0]?.actions[0]?.fields?.token).not.toBe(packets.alta.fields[2]?.value);
  });

  it('hides the changes of a private datum of a case, which are still changes', () => {
    const value = (data: string, to: Json, then?: JsonObject[]): JsonObject => ({ do: 'value', data, to, ...(then ? { then } : {}) });
    const steps: JsonObject[] = [{ actions: [value('stock', 2, [value('clave', 'zz-2')]), value('clave', 'zz-1'), value('clave', null)] }];
    const hidden = JSON.stringify(publicDiagram({ type: 'flow', scenarios: [{ id: 'x', data: { stock: 3, clave: 'zz-1' }, seen: { clave: { on: 'a' } }, steps }] }));
    expect(hidden).not.toContain('zz-');
    const { scenarios } = JSON.parse(hidden) as { scenarios: { data: JsonObject; seen: JsonObject; steps: JsonObject[] }[] };
    expect(scenarios[0]).toEqual({ id: 'x', data: { stock: 3, clave: '•••' }, seen: { clave: { on: 'a' } }, steps: [{ actions: [value('stock', 2, [value('clave', '•••1')]), value('clave', '•••'), value('clave', null)] }] });
  });

  it('hides what a tap writes in a private datum, and it still says whether the value changes', () => {
    const value = (data: string, to: Json, then?: JsonObject[]): JsonObject => ({ do: 'value', data, to, ...(then ? { then } : {}) });
    const out = publicDiagram({
      type: 'flow',
      taps: [{ on: 'a', actions: [value('stock', 1, [value('token', 'zz-3')]), value('token', 'zz-1'), value('token', 'zz-2')] }],
      scenarios: [
        { id: 'x', data: { stock: 3, token: 'zz-1' }, steps: [{ actions: [value('token', 'zz-2')] }] },
        { id: 'y', data: { token: 'zz-2' }, steps: [] },
      ],
      animate: { data: { token: 'zz-1' }, seen: { token: { on: 'a' } }, steps: [{ actions: [value('token', 'zz-3')] }] },
    });
    expect(JSON.stringify(out)).not.toContain('zz-');
    const { taps, scenarios, animate } = out as unknown as { animate: JsonObject; taps: { actions: { to: Json; then?: { to: Json }[] }[] }[]; scenarios: { data: JsonObject; steps: { actions: { to: Json }[] }[] }[] };
    const [stock, first, second] = taps[0]?.actions ?? [];
    expect(stock?.to).toBe(1);
    expect(first?.to).toBe(scenarios[0]?.data.token);
    expect(second?.to).toBe(scenarios[0]?.steps[0]?.actions[0]?.to);
    expect(second?.to).toBe(scenarios[1]?.data.token);
    expect(animate.data).toEqual({ token: scenarios[0]?.data.token });
    expect(new Set([first?.to, second?.to, stock?.then?.[0]?.to]).size).toBe(3);
  });

  it('leaves the columns that the drawing shows already', () => {
    const nodes = (more: JsonObject): JsonObject => ({ ...DIAGRAM, nodes: [{ id: 'a', title: 'A', table: 'gente', ...more }] });
    const readers: JsonObject[] = [{}, { show: ['correo'] }];
    for (const shown of readers) expect(JSON.stringify(publicDiagram(nodes(shown)))).toContain('luis@x.cl');
    expect(JSON.stringify(publicDiagram(nodes({ show: ['id', 'nombre'] })))).not.toContain('@x.cl');
  });

  it('hides a private column whatever else has its name or one of its values', () => {
    const named: JsonObject = { ...DIAGRAM, nodes: [{ id: 'correo', title: 'ana@x' }, { id: 'a', title: 'ana@x.cl', table: 'gente', show: ['nombre'] }] };
    const { datasets } = publicDiagram(named);
    expect(JSON.stringify(datasets)).not.toContain('@x.cl');
  });

  it('hides a key that is not shown, and its changes still find their row', () => {
    const out = publicDiagram({
      type: 'architecture',
      datasets: { users: { columns: [{ name: 'tarjeta', type: 'number' }, { name: 'nombre', type: 'text' }, { name: 'clave', type: 'number' }], rows: [[4111, 'Ana', 1], [4222, 'Beto', 2]] } },
      nodes: [{ id: 'a', title: 'A', table: 'users', show: ['nombre'] }],
      taps: [{ on: 'a', actions: [{ do: 'delete', data: 'users', key: '4111' }, { do: 'update', data: 'users', key: 4222, cells: { nombre: 'Bruno', clave: 9 } }, { do: 'insert', data: 'users', row: [4333, 'Eva', 3] }] }],
    });
    expect(JSON.stringify(out)).not.toMatch(/4111|4222|4333/);
    const { datasets, taps } = out as unknown as { datasets: { users: Dataset }; taps: { actions: RowChange[] }[] };
    const { rows } = (taps[0]?.actions ?? []).reduce(applyChange, datasets.users);
    expect(rows.map((row) => row[1])).toEqual(['Bruno', 'Eva']);
  });

  it('keeps only the type of the body of a packet with headers', () => {
    const out = publicDiagram({ bodies: { f: { format: 'xml', type: 'application/soap+xml', text: '<secreto/>' }, g: { format: 'json', text: '1' } }, packets: { p: { headers: true, body: 'f' }, q: { body: 'g' } } });
    expect(out).toEqual({ bodies: { f: { format: 'text', type: 'application/soap+xml', text: '' } }, packets: { p: { headers: true, body: 'f' }, q: {} } });
  });

  it('does not change the diagram that it is given', () => {
    expect(JSON.stringify(DIAGRAM)).toContain('tok_1');
  });

  it('takes a file with nothing in it, and names of the language', () => {
    expect(publicDiagram({ type: 'flow' })).toEqual({ type: 'flow' });
    expect(JSON.stringify(publicDiagram({ packets: JSON.parse('{"__proto__":{"fields":[{"name":"clave","value":"zz"}]}}') as JsonObject }))).not.toContain('zz');
  });
});

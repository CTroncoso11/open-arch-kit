import { describe, expect, test } from 'vitest';
import { exportMermaid } from '../convert/to-mermaid/index.js';
import { DiagramSpecSchema, FlowSpecSchema } from 'oak-format/engine/types.js';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';

const PATH = { via: [{ x: 120, y: 40 }, { x: -20, y: 300 }], exit: 'right', enter: 'top', labelAt: 0.3 };
const ATTRS = '[via: [120 40, -20 300], exit: right, enter: top, labelAt: 0.3]';

const parsed = (text: string): Record<string, unknown> => {
  const r = parseOak(text);
  expect(r.errors).toEqual([]);
  return r.data as Record<string, unknown>;
};

const roundTrip = (text: string): void => {
  expect(toOak(parsed(text))).toBe(text);
};

describe('manual edge path attributes', () => {
  test('reads via, exit, enter and labelAt on a flow edge', () => {
    const data = parsed(`flow right
a "A"
b "B"
a -> b : sí ${ATTRS}
`);
    expect(data.edges).toEqual([{ from: 'a', to: 'b', label: 'sí', ...PATH }]);
    expect(FlowSpecSchema.safeParse(data).success).toBe(true);
  });

  test('writes them back and the text round-trips', () => {
    const text = toOak({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', label: 'sí', ...PATH }] });
    expect(text).toContain(`a -> b : sí ${ATTRS}`);
    roundTrip(text);
  });

  test('round-trips on an architecture edge', () => {
    const text = toOak({ type: 'architecture', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', ...PATH }] });
    expect(text).toContain(`a -> b ${ATTRS}`);
    roundTrip(text);
  });

  test('round-trips on a state transition', () => {
    const text = toOak({ type: 'state', states: [{ id: 'a' }, { id: 'b' }], transitions: [{ from: 'a', to: 'b', ...PATH }] });
    expect(text).toContain(ATTRS);
    roundTrip(text);
  });

  test('round-trips on an er relation', () => {
    const text = toOak({ type: 'er', entities: [{ id: 'a' }, { id: 'b' }], relations: [{ from: 'a', to: 'b', fromCard: 'one', toCard: 'zero-many', identifying: false, ...PATH }] });
    expect(text).toContain(ATTRS);
    roundTrip(text);
  });

  test('round-trips on a class relation', () => {
    const text = toOak({ type: 'class', classes: [{ id: 'a' }, { id: 'b' }], relations: [{ from: 'a', to: 'b', kind: 'association', ...PATH }] });
    expect(text).toContain(ATTRS);
    roundTrip(text);
  });

  test('a malformed via point is reported on its line', () => {
    const r = parseOak(`flow right
a "A"
b "B"
a -> b [via: [120]]
`);
    expect(r.errors).toEqual([]);
    const result = FlowSpecSchema.safeParse(r.data);
    expect(result.success).toBe(false);
    const path = result.success ? [] : (result.error.issues[0]?.path ?? []);
    expect(path.slice(0, 3)).toEqual(['edges', 0, 'via']);
    expect(r.locate(path.filter((k): k is string | number => typeof k !== 'symbol'))?.line).toBe(4);
  });

  test('a bare side flag is ambiguous', () => {
    const r = parseOak(`flow right
a "A"
b "B"
a -> b [right]
`);
    expect(r.errors.some((e) => e.message.includes('exit: right') && e.message.includes('enter: right'))).toBe(true);
  });

  test('mermaid export reports the lost manual path', () => {
    const spec = DiagramSpecSchema.parse({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', via: [{ x: 1, y: 2 }] }] });
    expect(exportMermaid(spec).losses).toContain('Mermaid no conserva el trazado manual de las conexiones.');
  });
});

import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { drawingOf } from '../../../../src/commands/index.ts';
import { argsFor, itemOf, planOf, problemOf, READY_GROUPS, READY_ITEMS, rolesIn, withRole, type ReadyItem, type ReadyPlan } from './pieces';

const IDS = ['cliente', 'api', 'pagos', 'base', 'cola', 'worker', 'errores'];
const SHOP: JsonObject = { type: 'architecture', nodes: IDS.map((id) => ({ id, title: id })), edges: [{ from: 'cliente', to: 'api' }, { from: 'api', to: 'pagos' }] };
const BOXES = Object.fromEntries(IDS.map((id, i) => [id, { x: i * 200, y: 0, w: 120, h: 40 }]));

function item(kind: (typeof READY_GROUPS)[number], id: string): ReadyItem {
  const found = itemOf({ kind, id });
  if (!found) throw new Error(`sin ${id}`);
  return found;
}
function plan(piece: ReadyItem, doc = SHOP): ReadyPlan {
  const drawing = drawingOf(doc, BOXES);
  const choice = { roles: rolesIn(drawing, piece, {}), targets: ['api'], knob: undefined, order: 'flechas' } as const;
  return planOf('a.oak', doc, undefined, argsFor(piece, choice), BOXES, problemOf(piece, drawing, choice));
}
const written = ({ source }: ReadyPlan): JsonObject => JSON.parse(source?.text ?? '{}') as JsonObject;

describe('the ready pieces', () => {
  it('are twelve motions, four scenes, four chains and six cases, each with its words', () => {
    expect(READY_GROUPS.map((group) => READY_ITEMS[group].length)).toEqual([12, 4, 4, 6]);
    for (const { name, about, id } of READY_GROUPS.flatMap((group) => READY_ITEMS[group])) expect([name, about].every((text) => text !== '' && text !== id), id).toBe(true);
  });

  it.each(READY_GROUPS.flatMap((group) => READY_ITEMS[group].map((piece) => [group, piece.id, piece] as const)))('%s %s can be seen in a diagram, without a change in it', (_, _id, piece) => {
    const before = JSON.stringify(SHOP);
    const made = plan(piece);
    expect(made.problem).toBeUndefined();
    expect(made.steps.length).toBeGreaterThan(0);
    expect(written(made).animate).toMatchObject({ loop: false });
    expect(JSON.stringify(SHOP)).toBe(before);
  });

  it('is seen alone, also when the diagram has an animation', () => {
    const made = plan(item('motion', 'giro'), { ...SHOP, animate: { preset: 'walkthrough', durationMs: 900, steps: [{ label: 'otro' }, { label: 'más' }] } });
    expect(made.steps).toHaveLength(1);
    expect(written(made).animate).not.toHaveProperty('durationMs');
  });

  it('says the lines that it would add, and keeps the boxes in their place', () => {
    const made = plan(item('case', 'cola'));
    expect(made.lines).toEqual([{ from: 'api', to: 'cola' }, { from: 'cola', to: 'worker' }, { from: 'cola', to: 'errores' }]);
    expect((written(made).nodes as JsonObject[])[1]).toMatchObject({ id: 'api' });
    expect(plan(item('scene', 'caido')).lines).toEqual([]);
  });

  it('says why it cannot be used', () => {
    const two: JsonObject = { type: 'architecture', nodes: [{ id: 'cliente' }, { id: 'api' }], edges: [] };
    const none = drawingOf({ type: 'architecture', nodes: [] }, {});
    const choice = { roles: {}, targets: [], knob: undefined, order: 'flechas' } as const;
    expect(problemOf(item('case', 'cache'), drawingOf(two, {}), choice)).toBe('Necesita 4 cajas y el dibujo tiene 2 cajas.');
    expect(problemOf(item('scene', 'caido'), none, choice)).toMatch(/no tiene cajas/);
    expect(problemOf(item('motion', 'giro'), drawingOf(two, {}), choice)).toMatch(/Elige qué pieza/);
    const er: JsonObject = { type: 'er', entities: [{ id: 'cliente' }, { id: 'pago' }], relations: [] };
    expect(plan(item('scene', 'caido'), er).problem).toMatch(/Faltan líneas en el dibujo: cliente → pago/);
  });

  it('is drawn in the page that is open', () => {
    const pages: JsonObject = { type: 'pages', pages: [{ id: 'uno', name: 'Uno', diagram: { type: 'flow', nodes: [{ id: 'z' }], edges: [] } }, { id: 'dos', name: 'Dos', diagram: SHOP }] };
    const made = planOf('a.oak', pages, 'dos', { kind: 'motion', id: 'giro', ids: ['api'] }, BOXES);
    expect(written(made)).toMatchObject({ pages: [{ diagram: { type: 'flow' } }, { diagram: { animate: { steps: [{}] } } }] });
    expect(JSON.stringify((written(made).pages as JsonObject[])[0])).not.toContain('animate');
  });
});

describe('the boxes of the roles', () => {
  it('are guessed, and the chosen ones stay', () => {
    const drawing = drawingOf(SHOP, BOXES);
    expect(rolesIn(drawing, item('case', 'reintentos'), {})).toEqual({ client: 'cliente', api: 'api', pay: 'pagos' });
    expect(rolesIn(drawing, item('case', 'reintentos'), { pay: 'base', nada: 'api', api: 'ya-no-esta' })).toMatchObject({ client: 'cliente', api: 'api', pay: 'base' });
  });

  it('change places when one takes the box of another', () => {
    expect(withRole({ client: 'a', api: 'b' }, 'client', 'b')).toEqual({ client: 'b', api: 'a' });
    expect(withRole({ client: 'a', api: 'b' }, 'client', 'c')).toEqual({ client: 'c', api: 'b' });
  });
});

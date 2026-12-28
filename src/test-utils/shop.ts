import { objects } from 'oak-format/engine/model/parts/common.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';

/* A file of `format 3` where everything that names a piece names one. */

const row = (id: string, more: JsonObject = {}): JsonObject => ({ id, method: 'POST', path: `/${id}`, ...more });
const show = (...on: Json[]): JsonObject => ({ do: 'show', on });
export const SEND: JsonObject = { do: 'send', packet: 'pedido', path: ['app', 'api.crear', 'db'] };

export const SHOP: JsonObject = {
  type: 'architecture',
  format: 3,
  zones: [
    {
      id: 'z',
      title: 'Compra',
      nodes: [
        { id: 'app', title: 'App' },
        { id: 'api', title: 'API', endpoints: [row('crear', { body: 'pedido' }), row('ver')], meter: 'cpu', meterAs: 'bar', value: 20, max: 100 },
        { id: 'db', title: 'BD', table: 'ventas' },
      ],
    },
  ],
  edges: [
    { from: 'app', to: 'api.crear', latencyMs: 40, body: 'pedido' },
    { from: 'api.crear', to: 'db', latencyMs: 20 },
  ],
  packets: { pedido: { label: 'Pedido', body: 'pedido' } },
  bodies: { pedido: { format: 'json', text: '{"id":1}' } },
  datasets: {
    ventas: { columns: [{ name: 'pais', type: 'text' }, { name: 'total', type: 'number' }], rows: [['CL', 3], ['PE', 5]] },
    carga: { columns: [{ name: 'caja', type: 'text' }, { name: 'cpu', type: 'number' }], rows: [['api', 80], ['db', 20]] },
  },
  heat: { metric: 'cpu', data: 'carga', on: 'caja' },
  animate: { steps: [{ actions: [SEND, { do: 'camera', to: 'api', then: [show('db')] }] }] },
  scenarios: [
    { id: 'normal', title: 'Normal', expect: 201, steps: [{ actions: [SEND, { do: 'set', on: 'api', look: {}, metrics: { cpu: 90 } }] }] },
    { id: 'caido', steps: [{ label: 'Sin base', actions: [{ do: 'hide', on: ['db'] }] }] },
  ],
  taps: [
    { on: 'app', actions: [SEND] },
    { on: 'api.ver', hint: 'hand', actions: [show('db')] },
  ],
  traces: [{ title: 'Alta', limitMs: 100, calls: [{ from: 'app', to: 'api.crear', calls: [{ from: 'api.crear', to: 'db' }] }] }],
};

/** The same file with the drawing in a page and what it defines in the book, or in the page itself. */
export function shopPages(isShared: boolean): JsonObject {
  const { format, packets, bodies, datasets, ...rest } = SHOP;
  const defined: JsonObject = { packets: packets ?? {}, bodies: bodies ?? {}, datasets: datasets ?? {} };
  const pages: Json[] = [{ id: 'p', name: 'P', diagram: { ...rest, ...(isShared ? {} : defined) } }, { id: 'q', name: 'Q', diagram: { type: 'flow', nodes: [{ id: 'api', label: 'Otra' }], edges: [] } }];
  return { type: 'pages', format: format ?? 3, ...(isShared ? defined : {}), pages };
}

export const nodeOf = (doc: JsonObject, id: string): JsonObject => objects(objects(doc.zones).flatMap((zone) => objects(zone.nodes))).find((node) => node.id === id) ?? {};

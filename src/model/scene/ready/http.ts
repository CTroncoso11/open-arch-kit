import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { readyEs } from '../../../i18n/es/ready.js';
import type { ReadyTexts } from '../../../i18n/ready.js';
import { HTTP_METHODS, type HttpMethod } from 'oak-format/engine/model/data/types.js';
import type { MotionDefinition, PacketDefinition, SetLook } from 'oak-format/engine/model/scene/data.js';
import { walkActions } from 'oak-format/engine/model/scene/walk.js';
import { READY_LOOKS, READY_MOTIONS, playAction, sendAction, setAction } from './motions.js';
import type { ReadyBuild, ReadyDrawing, ReadyResult, ReadyRoles } from './index.js';

const BLUE = '#2f6db5';
const GREEN = '#3e8a2c';
const RED = '#b23a48';
const AMBER = '#8a6d00';
const GRAY = '#576b6e';
const TEAL = '#0b4f59';

export const READY_METHODS: Readonly<Partial<Record<HttpMethod, string>>> = { GET: BLUE, POST: GREEN, DELETE: RED };

export const READY_STATUS = [200, 201, 204, 400, 401, 404, 429, 500, 503] as const;
export type ReadyStatus = (typeof READY_STATUS)[number];

export const toneOf = (status: number): string => (status < 300 ? GREEN : status < 500 ? AMBER : RED);

const pill = (label: string | number, color = GRAY): PacketDefinition => ({ ...(label === '' ? {} : { label: String(label) }), shape: 'pill', color, size: 24 });
const dot = (color: string, size = 12): PacketDefinition => ({ shape: 'circle', color, size });

const WORDS = readyEs.packets;

/** Their words are the Spanish ones; `ready_apply` writes those of the language of the diagram. */
const PACKETS: readonly (readonly [string, PacketDefinition])[] = [
  ['pedido', { label: WORDS.pedido, shape: 'pill', color: '#c33c00', size: 20 }],
  ['pago', { label: '$', shape: 'circle', color: '#0b4f59', size: 24 }],
  ['ok', { label: 'OK', shape: 'pill', color: GREEN, size: 20 }],
  ['error', { label: 'Error', shape: 'pill', color: RED, size: 20 }],
  ['visita', { shape: 'circle', color: '#ff883d', size: 10 }],
  ['leer', pill('SELECT')],
  ['buscar', pill('GET')],
  ['guardar', pill('INSERT')],
  ['quitar', pill('DELETE')],
  ['cambiar', pill('UPDATE')],
  ['olvidar', pill('DEL')],
  ['filas', pill(WORDS.filas, TEAL)],
  ['cero', pill(WORDS.cero)],
  ['cobro', pill(WORDS.cobro, TEAL)],
  ['aprobado', pill('OK', GREEN)],
  ['dato', pill(WORDS.dato, TEAL)],
  ['nada', pill(WORDS.nada)],
  ['planb', pill('Plan B', AMBER)],
  ['mensaje', dot('#ff883d', 13)],
  ['malo', dot(RED, 15)],
  ['llamada', dot('#c33c00', 13)],
  ['revision', dot(GRAY, 9)],
];

export const READY_PACKETS: Readonly<Record<string, PacketDefinition>> = Object.fromEntries([
  ...PACKETS,
  ...Object.entries(READY_METHODS).map(([method, color]) => [method.toLowerCase(), pill(method, color)] as const),
  ...READY_STATUS.map((status) => [`r${status}`, pill(status, toneOf(status))] as const),
]);

const isMethod = (text: string): text is HttpMethod => HTTP_METHODS.some((method) => method === text);

export function httpPacket(methodOrStatus: string | number): PacketDefinition {
  const digits = /^r?(\d{3})$/i.exec(String(methodOrStatus))?.[1];
  if (digits !== undefined) {
    const status = Number(digits);
    return pill(status, status >= 100 && status <= 599 ? toneOf(status) : GRAY);
  }
  const text = String(methodOrStatus);
  const method = text.toUpperCase();
  return isMethod(method) ? pill(method, READY_METHODS[method] ?? GRAY) : pill(text);
}

/** The steps with a copy of the definitions that they use, in the lowest format that says them. */
export function buildResult(steps: readonly AnimateStep[], baseFormat: 2 | 3 = 2): ReadyResult {
  const actions = steps.flatMap((step) => walkActions(step.actions)).map(({ action }) => action);
  const sent = new Set(actions.flatMap((action) => (action.do === 'send' ? [action.packet] : [])));
  const played = new Set(actions.flatMap((action) => (action.do === 'play' ? [action.motion] : [])));
  const own = [...played].flatMap((name) => {
    const motion = Object.hasOwn(READY_MOTIONS, name) ? READY_MOTIONS[name] : undefined;
    return motion ? [{ name, ...motion }] : [];
  });
  const packets: Record<string, PacketDefinition> = Object.fromEntries(
    [...sent].map((name) => [name, structuredClone((Object.hasOwn(READY_PACKETS, name) ? READY_PACKETS[name] : undefined) ?? httpPacket(name))]),
  );
  const motions: Record<string, MotionDefinition> = Object.fromEntries(own.map(({ name, definition }) => [name, structuredClone(definition)]));
  return { motions, packets, steps: [...steps], format: own.some(({ format }) => format === 3) ? 3 : baseFormat };
}

export const titleOf = (drawing: ReadyDrawing, id: string): string => drawing.pieces.find((piece) => piece.id === id)?.title || id;

/** Whether each id is a box of the drawing and no two are the same one. */
export const areBoxes = (drawing: ReadyDrawing, ids: readonly string[]): boolean =>
  new Set(ids).size === ids.length && ids.every((id) => drawing.pieces.some((piece) => piece.id === id));

interface ReadyEndpoint {
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  ok: ReadyStatus;
  bad: readonly ReadyStatus[];
  asks: 'leer' | 'guardar' | 'quitar';
}

export type ReadyEndpointId = 'listar' | 'crear' | 'ver' | 'borrar';

export const READY_ENDPOINTS: Readonly<Record<ReadyEndpointId, ReadyEndpoint>> = {
  listar: { method: 'GET', path: '/pedidos', ok: 200, bad: [401, 500], asks: 'leer' },
  crear: { method: 'POST', path: '/pedidos', ok: 201, bad: [400, 401, 500], asks: 'guardar' },
  ver: { method: 'GET', path: '/pedidos/:id', ok: 200, bad: [401, 404, 500], asks: 'leer' },
  borrar: { method: 'DELETE', path: '/pedidos/:id', ok: 204, bad: [401, 404, 500], asks: 'quitar' },
};

/** No steps when a role that the endpoint uses has no box of its own. */
export function endpointSteps(
  drawing: ReadyDrawing,
  roles: ReadyRoles,
  endpointId: ReadyEndpointId,
  answer: number,
  toRow: boolean,
  texts: ReadyTexts,
): ReadyBuild {
  const at = (id: string): string => roles[id] ?? id;
  const [client, api, base, pay] = [at('client'), at('api'), at('base'), at('pay')];
  const e = READY_ENDPOINTS[endpointId];
  const status = e.bad.find((code) => code === answer) ?? e.ok;
  const good = status === e.ok;
  const refused = status === 400 || status === 401;
  const charges = endpointId === 'crear' && good;
  const boxes = [client, api, ...(refused ? [] : [base]), ...(charges ? [pay] : [])];
  if (!areBoxes(drawing, boxes)) return buildResult([]);
  const missing = missingLinks(drawing, [[client, api], ...boxes.slice(2).map((box) => [api, box] as const)]);
  if (missing.length > 0) return { missing };
  const row = toRow ? `${api}.${endpointId}` : api;
  const fine: SetLook = { fill: '#e6f4df', stroke: GREEN, weight: 1.5 };
  const wrong: SetLook = { fill: status < 500 ? '#fdf3cf' : '#fbe3e6', stroke: toneOf(status), weight: 1.5 };
  const t = texts.http.steps;
  const steps: AnimateStep[] = [
    { label: t.call(e.method, e.path), actions: [sendAction(e.method.toLowerCase(), [client, row], { overMs: 900, then: [playAction('golpe', row)] })] },
  ];
  if (refused) {
    steps.push({ label: status === 400 ? t.badData : t.badKey, holdMs: 900, actions: [playAction('tiembla', row, { times: 2 })] });
  } else {
    const reply = status === 404 ? 'cero' : e.asks === 'leer' ? 'filas' : 'aprobado';
    steps.push({
      label: status === 500 ? t.noAnswer : texts.http.asks[e.asks],
      actions: [
        sendAction(e.asks, [api, base], {
          overMs: 900,
          then:
            status === 500
              ? [setAction(base, READY_LOOKS.mal), playAction('tiembla', base, { times: 3 })]
              : [playAction('golpe', base), sendAction(reply, [base, api], { overMs: 900 })],
        }),
      ],
    });
    if (charges) {
      steps.push({
        label: t.charge(titleOf(drawing, pay)),
        actions: [sendAction('cobro', [api, pay], { overMs: 800, then: [playAction('golpe', pay), sendAction('aprobado', [pay, api], { overMs: 800 })] })],
      });
    }
  }
  steps.push({
    label: t.responds(status, texts.http.status[status]),
    holdMs: 2600,
    actions: [
      setAction(row, good ? fine : wrong),
      sendAction(`r${status}`, [row, client], {
        overMs: 900,
        then: [setAction(client, good ? READY_LOOKS.bien : status < 500 ? READY_LOOKS.duda : READY_LOOKS.mal), playAction(good ? 'rebote' : 'tiembla', client)],
      }),
    ],
  });
  return buildResult(steps, toRow ? 3 : 2);
}

export function missingLinks(drawing: ReadyDrawing, pairs: readonly (readonly [string, string])[]): { from: string; to: string }[] {
  const seen = new Set<string>();
  const missing: { from: string; to: string }[] = [];
  for (const [from, to] of pairs) {
    const key = JSON.stringify(from <= to ? [from, to] : [to, from]);
    if (seen.has(key)) continue;
    seen.add(key);
    const linked = from === to || drawing.links.some((link) => (link.from === from && link.to === to) || (link.from === to && link.to === from));
    if (!linked) missing.push({ from, to });
  }
  return missing;
}

import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { areBoxes, buildResult, missingLinks, titleOf } from './http.js';
import { CHAIN_ORDERS } from './chain.js';
import { READY_ARROWS, READY_LOOKS, playAction, sendAction, setAction } from './motions.js';
import type { ReadyBuilder, ReadyDrawing, ReadyKnob, ReadyPiece, ReadyRoleSpec, ReadyRoles, ReadySpec } from './index.js';

const at = (roles: ReadyRoles, id: string): string => roles[id] ?? id;

const clampKnob = (value: number | undefined, knob: ReadyKnob): number => {
  const chosen = value ?? knob.start;
  const whole = typeof chosen === 'number' && Number.isFinite(chosen) ? Math.round(chosen) : knob.start;
  return Math.min(knob.max, Math.max(knob.min, whole));
};

const KNOB_REINTENTOS: ReadyKnob = { min: 1, max: 3, start: 2 };
const KNOB_CIRCUITO: ReadyKnob = { min: 2, max: 6, start: 3 };
const KNOB_CACHE: ReadyKnob = { min: 1, max: 6, start: 3 };
const KNOB_COLA: ReadyKnob = { min: 1, max: 5, start: 3 };
const KNOB_REPARTO: ReadyKnob = { min: 1, max: 5, start: 3 };
const KNOB_LIMITE: ReadyKnob = { min: 1, max: 8, start: 4 };

const WAITS = [700, 1600, 3100] as const;

const buildReintentos: ReadyBuilder = (drawing, roles, knob, texts) => {
  const n = clampKnob(knob, KNOB_REINTENTOS);
  const [client, api, pay] = [at(roles, 'client'), at(roles, 'api'), at(roles, 'pay')];
  if (!areBoxes(drawing, [client, api, pay])) return buildResult([]);
  const missing = missingLinks(drawing, [[client, api], [api, pay]]);
  if (missing.length > 0) return { missing };
  const t = texts.cases.reintentos.steps;
  const steps: AnimateStep[] = [];
  for (let i = 0; i < n; i++) {
    const wait = WAITS[i] ?? 700;
    steps.push({
      label: t.attempt(i + 1, titleOf(drawing, pay)),
      actions: [
        setAction(pay, READY_LOOKS.mal),
        sendAction('post', i > 0 ? [api, pay] : [client, api, pay], {
          then: [playAction('tiembla', pay), sendAction('r503', [pay, api])],
        }),
      ],
    });
    steps.push({ label: t.wait(wait / 1000), holdMs: wait, actions: [setAction(api, READY_LOOKS.duda)] });
  }
  steps.push({
    label: t.success(n + 1),
    holdMs: 2600,
    actions: [
      setAction(api, READY_LOOKS.normal),
      setAction(pay, READY_LOOKS.bien),
      sendAction('post', [api, pay], {
        then: [playAction('rebote', pay), sendAction('r201', [pay, api, client], { then: [setAction(client, READY_LOOKS.bien)] })],
      }),
    ],
  });
  return buildResult(steps);
};

const buildCircuito: ReadyBuilder = (drawing, roles, knob, texts) => {
  const n = clampKnob(knob, KNOB_CIRCUITO);
  const [client, api, pay] = [at(roles, 'client'), at(roles, 'api'), at(roles, 'pay')];
  if (!areBoxes(drawing, [client, api, pay])) return buildResult([]);
  const missing = missingLinks(drawing, [[client, api], [api, pay]]);
  if (missing.length > 0) return { missing };
  const edge = { from: api, to: pay };
  const t = texts.cases.circuito.steps;
  const steps: AnimateStep[] = [
    {
      label: t.closed(n, titleOf(drawing, pay)),
      actions: [
        setAction(pay, READY_LOOKS.mal),
        sendAction('post', [api, pay], { count: n, everyMs: 650 }),
        sendAction('r503', [pay, api], { count: n, everyMs: 650, delayMs: 850 }),
      ],
    },
    {
      label: t.open,
      holdMs: 3200,
      actions: [
        setAction(edge, READY_ARROWS.cortada),
        sendAction('post', [client, api], { delayMs: 400, then: [sendAction('planb', [api, client])] }),
      ],
    },
    {
      label: t.halfOpen,
      actions: [
        setAction(edge, READY_ARROWS.prueba),
        sendAction('post', [api, pay], {
          delayMs: 400,
          then: [setAction(pay, READY_LOOKS.bien), sendAction('r201', [pay, api])],
        }),
      ],
    },
    {
      label: t.closedAgain,
      holdMs: 2600,
      actions: [
        setAction(edge, READY_ARROWS.entera),
        sendAction('llamada', [client, api, pay], { count: 3, everyMs: 320 }),
      ],
    },
  ];
  return buildResult(steps);
};

const buildCache: ReadyBuilder = (drawing, roles, knob, texts) => {
  const n = clampKnob(knob, KNOB_CACHE);
  const [client, api, cache, base] = [at(roles, 'client'), at(roles, 'api'), at(roles, 'cache'), at(roles, 'base')];
  if (!areBoxes(drawing, [client, api, cache, base])) return buildResult([]);
  const missing = missingLinks(drawing, [[client, api], [api, cache], [api, base]]);
  if (missing.length > 0) return { missing };
  const t = texts.cases.cache.steps;
  const steps: AnimateStep[] = [
    {
      label: t.miss,
      actions: [
        sendAction('get', [client, api], {
          then: [sendAction('buscar', [api, cache], { then: [sendAction('nada', [cache, api])] })],
        }),
      ],
    },
    {
      label: t.fill,
      actions: [
        sendAction('leer', [api, base], {
          then: [
            playAction('golpe', base),
            sendAction('dato', [base, api], {
              then: [
                sendAction('dato', [api, cache], { then: [setAction(cache, READY_LOOKS.bien)] }),
                sendAction('r200', [api, client]),
              ],
            }),
          ],
        }),
      ],
    },
    {
      label: t.hit(n),
      actions: [
        sendAction('get', [client, api], { overMs: 500, count: n, everyMs: 700 }),
        sendAction('dato', [cache, api], { overMs: 500, delayMs: 550, count: n, everyMs: 700 }),
        sendAction('r200', [api, client], { overMs: 500, delayMs: 1100, count: n, everyMs: 700 }),
      ],
    },
    {
      label: t.invalidate,
      holdMs: 2800,
      actions: [
        sendAction('cambiar', [api, base], {
          then: [
            playAction('golpe', base),
            sendAction('olvidar', [api, cache], {
              then: [setAction(cache, READY_LOOKS.normal), playAction('golpe', cache)],
            }),
          ],
        }),
      ],
    },
  ];
  return buildResult(steps);
};

const buildCola: ReadyBuilder = (drawing, roles, knob, texts) => {
  const n = clampKnob(knob, KNOB_COLA);
  const [api, queue, worker, dead] = [at(roles, 'api'), at(roles, 'queue'), at(roles, 'worker'), at(roles, 'dead')];
  if (!areBoxes(drawing, [api, queue, worker, dead])) return buildResult([]);
  const missing = missingLinks(drawing, [[api, queue], [queue, worker], [queue, dead]]);
  if (missing.length > 0) return { missing };
  const t = texts.cases.cola.steps;
  const steps: AnimateStep[] = [
    {
      label: t.arrive,
      actions: [sendAction('mensaje', [api, queue], { count: 6, everyMs: 130 }), setAction(queue, READY_LOOKS.calor, { delayMs: 700 })],
    },
    {
      label: t.work,
      actions: [
        sendAction('mensaje', [queue, worker], { overMs: 500, count: 3, everyMs: 520 }),
        setAction(queue, READY_LOOKS.normal, { delayMs: 1300 }),
      ],
    },
  ];
  for (let i = 0; i < n; i++) {
    steps.push({
      label: t.fail(i + 1, n),
      actions: [
        sendAction('malo', [queue, worker], {
          overMs: 600,
          then: [playAction('tiembla', worker), sendAction('malo', [worker, queue], { overMs: 600 })],
        }),
      ],
    });
  }
  steps.push({
    label: t.dead,
    holdMs: 2600,
    actions: [
      sendAction('malo', [queue, dead], {
        overMs: 1000,
        then: [setAction(dead, READY_LOOKS.mal), playAction('golpe', dead)],
      }),
      sendAction('mensaje', [queue, worker], { overMs: 500, count: 2, everyMs: 520, delayMs: 300 }),
    ],
  });
  return buildResult(steps);
};

const buildReparto: ReadyBuilder = (drawing, roles, knob, texts) => {
  const n = clampKnob(knob, KNOB_REPARTO);
  const [client, balancer, a, b, c] = [at(roles, 'client'), at(roles, 'balancer'), at(roles, 'a'), at(roles, 'b'), at(roles, 'c')];
  if (!areBoxes(drawing, [client, balancer, a, b, c])) return buildResult([]);
  const missing = missingLinks(drawing, [[client, balancer], [balancer, a], [balancer, b], [balancer, c]]);
  if (missing.length > 0) return { missing };
  const t = texts.cases.reparto.steps;
  const share = (ids: readonly string[]) =>
    ids.map((id, i) =>
      sendAction('llamada', [client, balancer, id], { overMs: 1100, count: n, everyMs: ids.length * 220, delayMs: i * 220 }),
    );
  const edge = { from: balancer, to: b };
  const steps: AnimateStep[] = [
    { label: t.share(n), actions: share([a, b, c]) },
    {
      label: t.fail(titleOf(drawing, b)),
      actions: [
        setAction(b, READY_LOOKS.mal),
        sendAction('revision', [balancer, b], {
          overMs: 600,
          count: 2,
          everyMs: 700,
          then: [playAction('tiembla', b, { times: 2 }), setAction(edge, READY_ARROWS.cortada)],
        }),
      ],
    },
    { label: t.others(titleOf(drawing, a), titleOf(drawing, c)), actions: share([a, c]) },
    {
      label: t.back(titleOf(drawing, b)),
      holdMs: 2800,
      actions: [
        sendAction('revision', [balancer, b], {
          overMs: 500,
          count: 4,
          everyMs: 320,
          then: [setAction(b, READY_LOOKS.bien), setAction(edge, READY_ARROWS.entera), playAction('rebote', b)],
        }),
      ],
    },
  ];
  return buildResult(steps);
};

const buildLimite: ReadyBuilder = (drawing, roles, knob, texts) => {
  const n = clampKnob(knob, KNOB_LIMITE);
  const [client, gate, api] = [at(roles, 'client'), at(roles, 'gate'), at(roles, 'api')];
  if (!areBoxes(drawing, [client, gate, api])) return buildResult([]);
  const missing = missingLinks(drawing, [[client, gate], [gate, api]]);
  if (missing.length > 0) return { missing };
  const t = texts.cases.limite.steps;
  const steps: AnimateStep[] = [
    { label: t.pass(n), actions: [sendAction('llamada', [client, gate, api], { count: n, everyMs: 260 })] },
    {
      label: t.blocked,
      actions: [
        sendAction('llamada', [client, gate], {
          then: [
            setAction(gate, READY_LOOKS.duda),
            playAction('tiembla', gate, { times: 2 }),
            sendAction('r429', [gate, client], { then: [setAction(client, READY_LOOKS.duda)] }),
          ],
        }),
      ],
    },
    { label: t.wait, holdMs: 1500 },
    {
      label: t.retry,
      holdMs: 3400,
      actions: [
        setAction(gate, READY_LOOKS.normal),
        setAction(client, READY_LOOKS.normal),
        sendAction('get', [client, gate, api], {
          then: [
            playAction('golpe', api),
            sendAction('r200', [api, gate, client], { then: [setAction(client, READY_LOOKS.bien)] }),
          ],
        }),
      ],
    },
  ];
  return buildResult(steps);
};

export const READY_CASES: readonly ReadySpec[] = [
  { id: 'reintentos', roles: [{ id: 'client' }, { id: 'api' }, { id: 'pay' }], knob: KNOB_REINTENTOS, build: buildReintentos },
  { id: 'circuito', roles: [{ id: 'client' }, { id: 'api' }, { id: 'pay' }], knob: KNOB_CIRCUITO, build: buildCircuito },
  { id: 'cache', roles: [{ id: 'client' }, { id: 'api' }, { id: 'cache' }, { id: 'base' }], knob: KNOB_CACHE, build: buildCache },
  { id: 'cola', roles: [{ id: 'api' }, { id: 'queue' }, { id: 'worker' }, { id: 'dead' }], knob: KNOB_COLA, build: buildCola },
  { id: 'reparto', roles: [{ id: 'client' }, { id: 'balancer' }, { id: 'a' }, { id: 'b' }, { id: 'c' }], knob: KNOB_REPARTO, build: buildReparto },
  { id: 'limite', roles: [{ id: 'client' }, { id: 'gate' }, { id: 'api' }], knob: KNOB_LIMITE, build: buildLimite },
];

const normalize = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const PATTERNS: Readonly<Record<string, readonly RegExp[]>> = {
  client: [/client/, /usuario/, /user/, /movil/, /mobile/],
  from: [/client/, /usuario/, /user/, /movil/, /mobile/],
  api: [/\bapi\b/, /backend/, /servicio/, /service/, /nestjs/],
  pay: [/pago/, /pay/, /banco/, /bank/, /cobro/],
  cache: [/cache/, /redis/],
  base: [/base/, /postgres/, /pedidos/, /\bdb\b/],
  queue: [/cola/, /queue/, /rabbit/, /kafka/, /mensaj/],
  worker: [/worker/, /trabajador/, /consumer/, /consumidor/],
  dead: [/error/, /dead/, /dlq/, /fallid/, /apart/],
  balancer: [/repart/, /balance/, /proxy/, /nginx/, /gateway/],
  gate: [/puerta/, /\bgate\b/, /gateway/],
  a: [/copia a\b/, /copy a\b/],
  b: [/copia b\b/, /copy b\b/],
  c: [/copia c\b/, /copy c\b/],
};

const SCENE_TARGET = [/pago/, /payment/, /server/, /servidor/, /api/, /base/];

export function suggestRoles(drawing: ReadyDrawing, readyCase: ReadyRoleSpec): ReadyRoles {
  const used = new Set<string>();
  const found: [string, string][] = [];
  const textOf = (piece: ReadyPiece): string => normalize(`${piece.id} ${piece.title}`);
  const take = (roleId: string, piece: ReadyPiece | undefined): ReadyPiece | undefined => {
    if (!piece || used.has(piece.id)) return undefined;
    used.add(piece.id);
    found.push([roleId, piece.id]);
    return piece;
  };
  const free = (): ReadyPiece[] => drawing.pieces.filter((piece) => !used.has(piece.id));
  const direct = (roleId: string): ReadyPiece | undefined => {
    const wanted = normalize(roleId);
    return free().find((piece) => normalize(piece.id) === wanted || normalize(piece.title) === wanted);
  };
  const matching = (patterns: readonly RegExp[]): ReadyPiece | undefined =>
    free().find((piece) => patterns.some((pattern) => pattern.test(textOf(piece))));
  const adjacent = (fromRole: string, direction: 'out' | 'in' | 'both' = 'out'): ReadyPiece[] => {
    const id = new Map(found).get(fromRole);
    if (id === undefined) return [];
    const ids = new Set<string>();
    for (const link of drawing.links) {
      if ((direction === 'out' || direction === 'both') && link.from === id) ids.add(link.to);
      if ((direction === 'in' || direction === 'both') && link.to === id) ids.add(link.from);
    }
    return free().filter((piece) => ids.has(piece.id));
  };
  const byId = new Map(drawing.pieces.map((piece) => [piece.id, piece]));
  const followed = CHAIN_ORDERS.flechas(drawing.pieces, drawing.links).flatMap((id) => byId.get(id) ?? []);
  const inOrder = (): ReadyPiece[] => followed.filter((piece) => !used.has(piece.id));
  const target = (): ReadyPiece | undefined => {
    for (const pattern of SCENE_TARGET) {
      const found = free().find((piece) => pattern.test(textOf(piece)));
      if (found) return found;
    }
    const sinks = free().filter((piece) => !drawing.links.some((link) => link.from === piece.id));
    const candidates = sinks.length > 0 ? sinks : free();
    return candidates[0];
  };
  const copies = (): ReadyPiece[] => {
    const next = adjacent('balancer').sort((a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id));
    return next.length > 0 ? next : free().sort((a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id));
  };

  for (const role of readyCase.roles) {
    const patterns = Object.hasOwn(PATTERNS, role.id) ? PATTERNS[role.id] : undefined;
    if (take(role.id, direct(role.id))) continue;
    if (take(role.id, patterns ? matching(patterns) : undefined)) continue;
    switch (role.id) {
      case 'client':
      case 'from':
        take(role.id, inOrder()[0]);
        break;
      case 'where':
        take(role.id, target());
        break;
      case 'api':
        take(role.id, adjacent('client')[0] ?? inOrder()[0]);
        break;
      case 'pay':
        take(role.id, adjacent('api')[0] ?? adjacent('where')[0] ?? free()[0]);
        break;
      case 'cache':
      case 'base':
      case 'queue':
        take(role.id, adjacent('api')[0] ?? free()[0]);
        break;
      case 'worker':
      case 'dead':
        take(role.id, adjacent('queue')[0] ?? free()[0]);
        break;
      case 'gate':
      case 'balancer':
        take(role.id, adjacent('client')[0] ?? inOrder()[0]);
        break;
      case 'a':
      case 'b':
      case 'c': {
        const index = role.id === 'a' ? 0 : role.id === 'b' ? 1 : 2;
        take(role.id, copies()[index]);
        break;
      }
      default:
        take(role.id, inOrder()[0]);
        break;
    }
  }
  return Object.fromEntries(found);
}

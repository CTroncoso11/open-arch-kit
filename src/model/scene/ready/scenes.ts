import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { areBoxes, buildResult, titleOf } from './http.js';
import { READY_ARROWS, READY_LOOKS, playAction, sendAction, setAction } from './motions.js';
import { way } from './chain.js';
import type { ReadyBuilder, ReadyDrawing, ReadyLink, ReadyMissing, ReadySpec } from './index.js';

/** Boxes that send visits at once: more would not fit on the screen. */
const CROWDS_MAX = 6;

interface Around {
  near: ReadyLink[];
  /** The neighbour of the box, one that calls it if there is one. */
  from?: string;
}

function around(drawing: ReadyDrawing, p: string): Around {
  const near = drawing.links.filter((link) => (link.from === p) !== (link.to === p) && areBoxes(drawing, [link.from, link.to]));
  const first = near.find((link) => link.to === p) ?? near[0];
  return { near, ...(first ? { from: first.from === p ? first.to : first.from } : {}) };
}

/** A box without neighbours in a drawing with other boxes: the link to offer. */
function loose(drawing: ReadyDrawing, p: string): ReadyMissing | undefined {
  const other = drawing.pieces.find((piece) => piece.id !== p);
  return other && { missing: [{ from: other.id, to: p }] };
}

const guessFrom = (drawing: ReadyDrawing, where: string): string => {
  const others = drawing.pieces.filter((piece) => piece.id !== where);
  const client = others.find((piece) => /cliente|client|usuario|user/i.test(`${piece.id} ${piece.title}`));
  const root = others.find((piece) => !drawing.links.some((link) => link.to === piece.id));
  return (client ?? root ?? others[0])?.id ?? where;
};

const buildCaido: ReadyBuilder = (drawing, roles, _knob, texts) => {
  const p = roles.where ?? '';
  if (!areBoxes(drawing, [p])) return buildResult([]);
  const { near, from } = around(drawing, p);
  const offer = from === undefined ? loose(drawing, p) : undefined;
  if (offer) return offer;
  const title = titleOf(drawing, p);
  const steps: AnimateStep[] = [
    {
      label: texts.scenes.caido.steps.working,
      ...(from === undefined ? {} : { actions: [sendAction('pedido', [from, p], { then: [playAction('golpe', p)] })] }),
    },
    {
      label: texts.scenes.caido.steps.down(title),
      holdMs: 2600,
      actions: [
        setAction(p, READY_LOOKS.mal),
        playAction('tiembla', p, { times: 3 }),
        ...near.map((link) => setAction({ from: link.from, to: link.to }, READY_ARROWS.mal)),
        ...(from !== undefined
          ? [sendAction('pedido', [from, p], { delayMs: 500, then: [sendAction('error', [p, from])] })]
          : []),
      ],
    },
    {
      label: texts.scenes.caido.steps.back,
      holdMs: 2400,
      actions: [
        setAction(p, READY_LOOKS.bien),
        ...near.map((link) => setAction({ from: link.from, to: link.to }, READY_ARROWS.bien)),
        playAction('rebote', p),
        ...(from !== undefined
          ? [sendAction('pedido', [from, p], { delayMs: 500, then: [sendAction('ok', [p, from])] })]
          : []),
      ],
    },
  ];
  return buildResult(steps);
};

const buildAprobado: ReadyBuilder = (drawing, roles, _knob, texts) => {
  const p = roles.where ?? '';
  if (!areBoxes(drawing, [p])) return buildResult([]);
  const start = roles.from || guessFrom(drawing, p);
  let path: string[];
  if (start === p) {
    const { from } = around(drawing, p);
    if (from === undefined) {
      return (
        loose(drawing, p) ??
        buildResult([{ label: texts.scenes.aprobado.steps.approved, holdMs: 2600, actions: [setAction(p, READY_LOOKS.bien), playAction('rebote', p)] }])
      );
    }
    path = [from, p];
  } else {
    if (!areBoxes(drawing, [start])) return buildResult([]);
    path = way(drawing.links, start, p);
    if (path.length < 2) return { missing: [{ from: start, to: p }] };
  }
  const back = [...path].reverse();
  const last = back.at(-1) ?? start;
  const steps: AnimateStep[] = [
    {
      label: texts.scenes.aprobado.steps.pay(titleOf(drawing, p)),
      actions: [sendAction('pago', path, { then: [playAction('golpe', p)] })],
    },
    {
      label: texts.scenes.aprobado.steps.approved,
      holdMs: 2600,
      actions: [
        setAction(p, READY_LOOKS.bien),
        sendAction('ok', back, { delayMs: 200, then: [setAction(last, READY_LOOKS.bien), playAction('rebote', last)] }),
      ],
    },
  ];
  return buildResult(steps);
};

const buildTrafico: ReadyBuilder = (drawing, roles, _knob, texts) => {
  const p = roles.where ?? '';
  if (!areBoxes(drawing, [p])) return buildResult([]);
  const near = [...new Set(around(drawing, p).near.map((link) => (link.from === p ? link.to : link.from)))].slice(0, CROWDS_MAX);
  const offer = near.length === 0 ? loose(drawing, p) : undefined;
  if (offer) return offer;
  const title = titleOf(drawing, p);
  const crowd = (count: number, everyMs: number) => near.map((from) => sendAction('visita', [from, p], { count, everyMs }));
  const steps: AnimateStep[] = [
    { label: texts.scenes.trafico.steps.normal, actions: crowd(3, 420) },
    {
      label: texts.scenes.trafico.steps.crowd(title),
      actions: [
        ...crowd(14, 120),
        setAction(p, READY_LOOKS.calor, { delayMs: 700, overMs: 900, then: [playAction('tiembla', p, { times: 3 })] }),
      ],
    },
    {
      label: texts.scenes.trafico.steps.down,
      holdMs: 2200,
      actions: [setAction(p, READY_LOOKS.bien, { overMs: 700 }), ...crowd(3, 420)],
    },
  ];
  return buildResult(steps);
};

const buildNueva: ReadyBuilder = (drawing, roles, _knob, texts) => {
  const p = roles.where ?? '';
  if (!areBoxes(drawing, [p])) return buildResult([]);
  const { from } = around(drawing, p);
  const offer = from === undefined ? loose(drawing, p) : undefined;
  if (offer) return offer;
  const title = titleOf(drawing, p);
  const steps: AnimateStep[] = [
    { label: texts.scenes.nueva.steps.old, holdMs: 1100, actions: [{ do: 'hide', on: [p], with: 'slide-down', overMs: 500 }] },
    {
      label: texts.scenes.nueva.steps.enter(title),
      holdMs: 1500,
      actions: [{ do: 'show', on: [p], with: 'grow', overMs: 600 }, setAction(p, READY_LOOKS.bien, { overMs: 100 })],
    },
    {
      label: texts.scenes.nueva.steps.quiet,
      holdMs: 2200,
      ...(from !== undefined
        ? { actions: [sendAction('pedido', [from, p], { then: [playAction('golpe', p), sendAction('ok', [p, from])] })] }
        : {}),
    },
  ];
  return buildResult(steps);
};

export const READY_SCENES: readonly ReadySpec[] = [
  { id: 'caido', roles: [{ id: 'where' }], build: buildCaido },
  { id: 'aprobado', roles: [{ id: 'where' }, { id: 'from', optional: true }], build: buildAprobado },
  { id: 'trafico', roles: [{ id: 'where' }], build: buildTrafico },
  { id: 'nueva', roles: [{ id: 'where' }], build: buildNueva },
];

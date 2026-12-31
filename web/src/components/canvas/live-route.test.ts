// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { routeDrawing } from 'oak-format/engine/render/corner-loops.js';
import { roundedPathData, type Point } from 'oak-format/engine/render/geometry.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { routeFromContext, type RouteContext } from 'oak-format/engine/render/route.js';
import { LiveRoute, readContext } from './live-route';

const ctx: RouteContext = {
  edges: [{ id: 'e0', from: 'a', to: 'b' }],
  leaves: { a: { x: 0, y: 0, width: 100, height: 50 }, b: { x: 300, y: 0, width: 100, height: 50 } },
  obstacles: [],
  centered: [],
};

const [first = { x: 0, y: 0 }, last = first] = [0, -1].map((at) => routeFromContext(ctx).get('e0')?.points.at(at));
/** A line with the ends of the laid one, that no router gives: a line that is laid again is another one. */
const DRAWN = `M${first.x} ${first.y}L200 70Q200 77 206 77L${last.x} ${last.y}`;

function fixture(meta: string): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="class" viewBox="0 0 500 200">
    <metadata class="oak-route">${meta}</metadata>
    <g class="oak-edge" data-index="0"><path d="${DRAWN}"/><path class="oak-hit" d="${DRAWN}"/></g>
    <g class="oak-ecard" data-index="0"><text x="${first.x + 4}" y="${first.y - 6}">1</text><text x="${last.x - 4}" y="${last.y + 12}" transform="rotate(0)">*</text></g>
  </svg>`;
  const svg = document.querySelector('svg');
  if (!(svg instanceof SVGSVGElement)) throw new Error('sin svg');
  return svg;
}

beforeAll(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s.replace(/["\\]/g, '\\$&') });
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('LiveRoute', () => {
  it('ignores missing, malformed or invalid route metadata', () => {
    document.body.innerHTML = '<svg data-oak="er"></svg>';
    expect(LiveRoute.read(document.querySelector('svg') as SVGSVGElement)).toBeUndefined();
    expect(LiveRoute.read(fixture('{oops'))).toBeUndefined();
    expect(LiveRoute.read(fixture('{"edges":[]}'))).toBeUndefined();
  });

  it('re-routes moved nodes, carries end texts along and restores everything', () => {
    const svg = fixture(JSON.stringify(ctx));
    const route = LiveRoute.read(svg);
    expect(route).toBeDefined();
    const paths = [...svg.querySelectorAll('g.oak-edge path')];
    const [startText, endText] = [...svg.querySelectorAll('g.oak-ecard text')];

    route?.update(new Set(['b']), 0, 100);
    const moved = routeFromContext({ ...ctx, leaves: { ...ctx.leaves, b: { x: 300, y: 100, width: 100, height: 50 } } }).get('e0');
    const before = routeFromContext(ctx).get('e0');
    expect(paths[0]?.getAttribute('d')).not.toBe(DRAWN);
    expect(paths[0]?.getAttribute('d')).toBe(paths[1]?.getAttribute('d'));

    const dEnd = { x: (moved?.points.at(-1)?.x ?? 0) - (before?.points.at(-1)?.x ?? 0), y: (moved?.points.at(-1)?.y ?? 0) - (before?.points.at(-1)?.y ?? 0) };
    const dStart = { x: (moved?.points[0]?.x ?? 0) - (before?.points[0]?.x ?? 0), y: (moved?.points[0]?.y ?? 0) - (before?.points[0]?.y ?? 0) };
    expect(endText?.getAttribute('transform')).toBe(`rotate(0) translate(${dEnd.x} ${dEnd.y})`);
    expect(startText?.getAttribute('transform')).toBe(`translate(${dStart.x} ${dStart.y})`);

    route?.restore();
    expect(paths.map((p) => p.getAttribute('d'))).toEqual([DRAWN, DRAWN]);
    expect(startText?.hasAttribute('transform')).toBe(false);
    expect(endText?.getAttribute('transform')).toBe('rotate(0)');
  });

  it('keeps the lines at their ports, and knows where they are straight', () => {
    const ports: RouteContext = {
      ...ctx,
      edges: [
        { id: 'e0', from: 'a', to: 'b', exit: 'right', enter: 'left', exitAt: 0.2, enterAt: 0.8 },
        { id: 'e1', from: 'a', to: 'c', exit: 'right', enter: 'left', exitAt: 0.2, enterAt: 0.5 },
      ],
      leaves: { ...ctx.leaves, c: { x: 300, y: 200, width: 100, height: 50 } },
    };
    const svg = fixture(JSON.stringify(ports));
    const route = LiveRoute.read(svg);
    expect(route?.straights(new Set(['b']))).toEqual({ x: [], y: [{ by: -30, own: { x: 300, y: 40 }, other: { x: 100, y: 10 } }] });
    expect(route?.straights(new Set(['a', 'b', 'c']))).toEqual({ x: [], y: [] });
    route?.update(new Set(['a']), 0, 100);
    const laid = routeFromContext({ ...ports, leaves: { ...ports.leaves, a: { x: 0, y: 100, width: 100, height: 50 } } }).get('e0');
    expect(laid?.points[0]?.y).toBe(110);
    expect(svg.querySelector('path.oak-hit')?.getAttribute('d')).toBe(roundedPathData(laid?.points ?? []));
  });

  it('carries the end texts of a faded edge along', () => {
    const svg = fixture(JSON.stringify(ctx));
    const card = svg.querySelector('g.oak-ecard');
    if (card) card.innerHTML = `<g class="oak-own" opacity="0.4">${card.innerHTML}</g>`;
    LiveRoute.read(svg)?.update(new Set(['b']), 0, 100);
    expect(card?.querySelector('.oak-own')?.hasAttribute('transform')).toBe(false);
    expect([...svg.querySelectorAll('g.oak-ecard text')].map((t) => t.getAttribute('transform'))).toEqual([expect.stringContaining('translate('), expect.stringContaining('translate(')]);
  });

  it('keeps a wide line as short of its boxes as it was drawn', () => {
    const drag = (body: (full: string) => string, doc: RouteContext, meta: 'oak-route' | 'oak-arrows'): string[] => {
      const laid = (c: RouteContext): Point[] => routeFromContext(c).get(doc.edges[0]?.id ?? '')?.points ?? [];
      document.body.innerHTML = `<svg data-oak="flow"><metadata class="${meta}">${JSON.stringify(doc)}</metadata>${body(roundedPathData(laid(doc), 0))}</svg>`;
      const svg = document.querySelector('svg');
      if (!(svg instanceof SVGSVGElement)) throw new Error('sin svg');
      const route = LiveRoute.read(svg);
      const before = [...svg.querySelectorAll('path')].map((p) => p.getAttribute('d') ?? '');
      route?.update(new Set(['a', 'b']), 0, 100);
      const after = [...svg.querySelectorAll('path')].map((p) => p.getAttribute('d') ?? '');
      route?.restore();
      expect([...svg.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual(before);
      return after;
    };
    const flat: RouteContext = { ...ctx, edges: [{ id: 'e0', from: 'a', to: 'b', route: 'straight' }] };
    expect(drag((full) => `<g class="oak-edge" data-index="0"><path d="M103 25L290 25"/><path class="oak-hit" d="${full}"/></g>`, flat, 'oak-route')).toEqual(['M103 125L290 125', 'M100 125L300 125']);
    const arrow: RouteContext = { ...ctx, edges: [{ id: 'f', from: 'a', to: 'b', route: 'straight' }] };
    expect(drag(() => '<g class="oak-shape sh-arrow" data-id="f" data-ends="100,25,300,25"><path class="sh-body" d="M100 25L290 25"/></g>', arrow, 'oak-arrows')).toEqual(['M100 125L290 125']);
  });

  it('puts the label of a wide line where it is drawn when the drag ends', async () => {
    const drawn = async (route: string, y: number): Promise<string> => {
      const doc: JsonObject = { type: 'flow', format: 2, nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', label: 'pide el pago', weight: 14, route }], positions: { a: { x: 0, y: 0 }, b: { x: 300, y } } };
      return (await renderDiagram(readDiagram(doc).spec, { editor: true })).svg;
    };
    const place = (label: Element | null): number[] => ['data-x', 'data-y'].map((name) => Number(label?.getAttribute(name)));
    for (const route of ['straight', 'curved']) {
      document.body.innerHTML = await drawn(route, 160);
      const [x = 0, y = 0] = place(document.querySelector('.oak-elabel'));
      document.body.innerHTML = await drawn(route, 60);
      const svg = document.querySelector('svg');
      if (!(svg instanceof SVGSVGElement)) throw new Error('sin svg');
      const [fromX = 0, fromY = 0] = place(svg.querySelector('.oak-elabel'));
      LiveRoute.read(svg)?.update(new Set(['b']), 0, 100);
      expect(svg.querySelector('.oak-elabel')?.getAttribute('transform'), route).toBe(`translate(${x - fromX} ${y - fromY})`);
    }
  });

  it('carries the end texts of a class to where they are drawn when the drag ends', async () => {
    const classes = (y: number): JsonObject => ({
      type: 'class',
      format: 2,
      classes: [{ id: 'a' }, { id: 'b' }],
      relations: [{ from: 'a', to: 'b', kind: 'association', fromCard: '1', toCard: '*' }, { from: 'b', to: 'b', kind: 'association', fromCard: '0..1', toCard: '*' }],
      positions: { a: { x: 0, y: 0 }, b: { x: 400, y } },
    });
    const drawn = async (y: number): Promise<SVGSVGElement> => {
      document.body.innerHTML = (await renderDiagram(readDiagram(classes(y)).spec, { editor: true })).svg;
      const svg = document.querySelector('svg');
      if (!(svg instanceof SVGSVGElement)) throw new Error('no drawing');
      return svg;
    };
    const texts = (svg: SVGSVGElement): number[][] =>
      [...svg.querySelectorAll('.oak-ecard text')].map((t) => {
        const [, dx = 0, dy = 0] = /translate\((\S+) (\S+)\)/.exec(t.getAttribute('transform') ?? '') ?? [];
        return [Number(t.getAttribute('x')) + Number(dx), Number(t.getAttribute('y')) + Number(dy)];
      });
    const wanted = texts(await drawn(140));
    expect(wanted).toHaveLength(2);
    const svg = await drawn(100);
    LiveRoute.read(svg)?.update(new Set(['b']), 0, 40);
    expect(texts(svg)).toEqual(wanted);
  });

  it('draws the loops of er and class as they are when the drag ends', async () => {
    const drawn = async (type: string, look: JsonObject, y: number): Promise<SVGSVGElement> => {
      const ends = [['a', 'b'], ['b', 'b'], ['b', 'b']].map(([from = '', to = '']) => ({ from, to, label: from === to ? 'jefe' : 'consulta el saldo', ...look }));
      const doc: JsonObject = {
        type,
        format: 2,
        ...(type === 'er'
          ? { entities: [{ id: 'a' }, { id: 'b' }], relations: ends.map((e) => ({ ...e, fromCard: 'one', toCard: 'zero-many' })) }
          : { classes: [{ id: 'a' }, { id: 'b' }], relations: ends.map((e) => ({ ...e, kind: 'composition' })) }),
        positions: { a: { x: 0, y: 0 }, b: { x: 260, y } },
      };
      document.body.innerHTML = (await renderDiagram(readDiagram(doc).spec, { editor: true })).svg;
      const svg = document.querySelector('svg');
      if (!(svg instanceof SVGSVGElement)) throw new Error('sin svg');
      return svg;
    };
    const lines = (svg: SVGSVGElement): (string | null)[] => [...svg.querySelectorAll('.oak-edge .oak-hit')].map((p) => p.getAttribute('d'));
    const labels = (svg: SVGSVGElement): number[][] =>
      [...svg.querySelectorAll<SVGGElement>('.oak-elabel')].map(({ dataset, attributes }) => {
        const [, x = 0, y = 0] = /translate\((\S+) (\S+)\)/.exec(attributes.getNamedItem('transform')?.value ?? '') ?? [];
        return [Number(dataset.x) + Number(x), Number(dataset.y) + Number(y)];
      });
    const looks: JsonObject[] = [{}, { weight: 14 }, { headSize: 3 }, { weight: 5, route: 'ortho' }, { weight: 5, labelAt: 0.3 }];
    for (const type of ['er', 'class']) {
      for (const look of looks) {
        const dropped = await drawn(type, look, 100);
        const [wantedLines, wantedLabels] = [lines(dropped), labels(dropped)];
        const svg = await drawn(type, look, 60);
        expect(lines(svg)).not.toEqual(wantedLines);
        LiveRoute.read(svg)?.update(new Set(['b']), 0, 40);
        expect(lines(svg), `${type} ${JSON.stringify(look)}`).toEqual(wantedLines);
        expect(labels(svg), `${type} ${JSON.stringify(look)}`).toEqual(wantedLabels);
      }
    }
  });

  it('keeps straight and curved edges in their style while dragging', () => {
    for (const style of ['straight', 'curved'] as const) {
      const styled: RouteContext = { ...ctx, edges: [{ id: 'e0', from: 'a', to: 'b', route: style }] };
      const svg = fixture(JSON.stringify(styled));
      LiveRoute.read(svg)?.update(new Set(['b']), 0, 120);
      const d = svg.querySelector('g.oak-edge path')?.getAttribute('d') ?? '';
      const points = d.match(/[ML]/g)?.length ?? 0;
      if (style === 'straight') expect(d).toMatch(/^M[\d.-]+ [\d.-]+L[\d.-]+ [\d.-]+$/);
      else expect(points).toBeGreaterThan(4);
    }
  });

  it('keeps routing through the via points of an edge after update', () => {
    const via = [{ x: 200, y: 150 }];
    const manual: RouteContext = { ...ctx, edges: [{ id: 'e0', from: 'a', to: 'b', via }] };
    const svg = fixture(JSON.stringify(manual));
    LiveRoute.read(svg)?.update(new Set(['b']), 0, 20);
    const d = svg.querySelector('g.oak-edge path')?.getAttribute('d') ?? '';
    expect(d).toContain('200');
    expect(d).toContain('150');
  });
});

describe('LiveRoute with turned elements', () => {
  const turned: RouteContext = { ...ctx, turns: { b: { angle: 30 } } };
  const end = (svg: SVGSVGElement): string | undefined => svg.querySelector('g.oak-edge path')?.getAttribute('d')?.split('L').at(-1);
  const last = (c: RouteContext): string => {
    const p = routeFromContext(c).get('e0')?.points.at(-1);
    return `${p?.x} ${p?.y}`;
  };

  it('keeps the turn of an element that is dragged', () => {
    const svg = fixture(JSON.stringify(turned));
    LiveRoute.read(svg)?.update(new Set(['b']), 0, 100);
    expect(end(svg)).toBe(last({ ...turned, leaves: { ...ctx.leaves, b: { x: 300, y: 100, width: 100, height: 50 } } }));
  });

  it('follows an element that turns, and one that goes back to upright', () => {
    const svg = fixture(JSON.stringify(turned));
    const route = LiveRoute.read(svg);
    route?.turn(new Map([['b', { angle: 60 }]]));
    expect(end(svg)).toBe(last({ ...ctx, turns: { b: { angle: 60 } } }));
    route?.turn(new Map([['b', undefined]]));
    expect(end(svg)).toBe(last(ctx));
  });
});

describe('LiveRoute and the lines a turned body covers', () => {
  const through: RouteContext = {
    edges: [{ id: 'e0', from: 'a', to: 'b' }],
    leaves: { a: { x: 0, y: 100, width: 100, height: 50 }, b: { x: 600, y: 100, width: 100, height: 50 }, wide: { x: 220, y: 0, width: 260, height: 50 } },
    obstacles: [],
    centered: [],
  };

  it('go around it while it turns, and back when it no longer covers them', () => {
    const svg = fixture(JSON.stringify(through));
    const path = (): string | null | undefined => svg.querySelector('g.oak-edge path')?.getAttribute('d');
    const laid = (turns: RouteContext['turns']): string => roundedPathData(routeFromContext({ ...through, turns }).get('e0')?.points ?? []);
    const route = LiveRoute.read(svg);
    route?.turn(new Map([['wide', { angle: 10 }]]));
    expect(path()).toBe(DRAWN);
    route?.turn(new Map([['wide', { angle: 90 }]]));
    expect(path()).toBe(laid({ wide: { angle: 90 } }));
    expect(path()).not.toBe(laid({}));
    route?.turn(new Map([['wide', undefined]]));
    expect(path()).toBe(laid({}));
    route?.restore();
    expect(path()).toBe(DRAWN);
  });
});

describe('LiveRoute while dragging', () => {
  const two: RouteContext = {
    edges: [
      { id: 'e0', from: 'a', to: 'b' },
      { id: 'e1', from: 'c', to: 'd' },
    ],
    leaves: {
      a: { x: 0, y: 0, width: 100, height: 50 },
      b: { x: 300, y: 0, width: 100, height: 50 },
      c: { x: 0, y: 300, width: 100, height: 50 },
      d: { x: 300, y: 300, width: 100, height: 50 },
    },
    obstacles: [],
    centered: [],
  };

  function sheet(): SVGSVGElement {
    document.body.innerHTML = `<svg data-oak="flow"><metadata class="oak-route">${JSON.stringify(two)}</metadata>
      <g class="oak-edge" data-index="0"><path d="M0 0L1 1"/></g><g class="oak-edge" data-index="1"><path d="M0 0L1 1"/></g></svg>`;
    const svg = document.querySelector('svg');
    if (!(svg instanceof SVGSVGElement)) throw new Error('sin svg');
    return svg;
  }

  const paths = (svg: SVGSVGElement): (string | null)[] => [...svg.querySelectorAll('g.oak-edge path')].map((p) => p.getAttribute('d'));

  it('re-routes only the edges of the moved nodes', () => {
    const svg = sheet();
    LiveRoute.read(svg)?.update(new Set(['b']), 0, 100);
    const [e0, e1] = paths(svg);
    expect(e0).not.toBe('M0 0L1 1');
    expect(e1).toBe('M0 0L1 1');
  });

  it('runs at most one update per frame, with the latest offset, and drops it on restore', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frames[id - 1] = () => undefined;
    });
    const svg = sheet();
    const route = LiveRoute.read(svg);
    route?.schedule(new Set(['b']), 0, 10);
    route?.schedule(new Set(['b']), 0, 60);
    route?.schedule(new Set(['b']), 0, 100);
    expect(frames).toHaveLength(1);
    expect(paths(svg)[0]).toBe('M0 0L1 1');
    frames[0]?.(0);
    const once = paths(svg)[0];
    const direct = sheet();
    LiveRoute.read(direct)?.update(new Set(['b']), 0, 100);
    expect(once).toBe(paths(direct)[0]);

    route?.schedule(new Set(['b']), 0, 200);
    route?.restore();
    frames[1]?.(0);
    expect(paths(svg)[0]).toBe('M0 0L1 1');
    vi.unstubAllGlobals();
  });
});

describe('LiveRoute and the last look at the lines', () => {
  const LANES: JsonObject = {
    type: 'flow',
    format: 2,
    nodes: [{ id: 'cart', label: 'Carro' }, { id: 'pay', label: 'Pagar' }, { id: 'done', label: 'Listo' }, { id: 'valid', label: '¿Hay stock?', kind: 'decision' }, { id: 'order', label: 'Crear pedido' }, { id: 'charge', label: 'Cobrar' }],
    lanes: [
      { id: 'web', title: 'Tienda', nodes: ['cart', 'pay', 'done'] },
      { id: 'core', title: 'Pedidos', nodes: ['valid', 'order'] },
      { id: 'bank', title: 'Banco', nodes: ['charge'] },
    ],
    edges: [
      { from: 'cart', to: 'valid', label: 'revisa' },
      { from: 'valid', to: 'pay', label: 'sí' },
      { from: 'valid', to: 'cart', label: 'no' },
      { from: 'pay', to: 'charge', label: 'cobra' },
      { from: 'charge', to: 'order', label: 'pagado' },
      { from: 'order', to: 'done' },
      { from: 'cart', to: 'done', label: 'sale' },
    ],
  };
  const drawn = async (doc: JsonObject): Promise<SVGSVGElement> => {
    document.body.innerHTML = (await renderDiagram(readDiagram(doc).spec, { editor: true })).svg;
    const svg = document.querySelector('svg');
    if (!(svg instanceof SVGSVGElement)) throw new Error('sin svg');
    return svg;
  };
  const lines = (svg: SVGSVGElement): (string | null)[] => [...svg.querySelectorAll('.oak-edge .oak-hit')].map((p) => p.getAttribute('d'));

  /** With all in its place, as the first drag leaves it: until then the lines are of the automatic layout. */
  const placed = (svg: SVGSVGElement, moved?: string, dy = 0): JsonObject => ({
    ...LANES,
    positions: Object.fromEntries(
      [...svg.querySelectorAll('g.oak-node')].map((g) => {
        const id = g.getAttribute('data-id') ?? '';
        return [id, { x: Number(g.getAttribute('data-x')), y: Number(g.getAttribute('data-y')) + (id === moved ? dy : 0) }];
      }),
    ),
  });

  it('lays a drawing with lanes as the server drew it, before a drag and where it ends', async () => {
    const auto = await drawn(LANES);
    const still = placed(auto);
    const ends = placed(auto, 'charge', 40);
    const after = lines(await drawn(ends));
    const svg = await drawn(still);
    expect(readContext(svg)?.tidy?.frames).toHaveLength(3);
    const before = lines(svg);
    const routed = routeDrawing(readContext(svg) ?? ctx, svg.getAttribute('data-oak'), svg.hasAttribute('data-format'));
    expect([...svg.querySelectorAll('.oak-edge')].map((g) => roundedPathData(routed.get(`e${g.getAttribute('data-index')}`)?.points ?? []))).toEqual(before);
    LiveRoute.read(svg)?.update(new Set(['charge']), 0, 40);
    expect(lines(svg)).not.toEqual(before);
    expect(lines(svg)).toEqual(after);
  });

  it('keeps the outlines, the frames and the fixed lines that the engine says', () => {
    const tidy = { frames: [{ x: 0, y: 0, width: 9, height: 9 }], titles: [], fixed: ['e0'], outlines: { a: { angle: 0 } } };
    expect(readContext(fixture(JSON.stringify({ ...ctx, tidy })))?.tidy).toEqual(tidy);
    expect(readContext(fixture(JSON.stringify({ ...ctx, tidy: { frames: 'no' } })))).toBeUndefined();
  });

  it('a drag goes without it until the pointer rests, and ends with it', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    // A line beside another box: only the last look takes it away from there.
    const near: RouteContext = { ...ctx, leaves: { ...ctx.leaves, c: { x: 150, y: 27, width: 80, height: 60 } }, tidy: {} };
    const at = (c: RouteContext): string => roundedPathData(routeDrawing(c, 'class', false).get('e0')?.points ?? []);
    const { tidy: _tidy, ...plain } = near;
    const now = (c: RouteContext): RouteContext => ({ ...c, leaves: { ...c.leaves, b: { x: 300, y: 2, width: 100, height: 50 } } });
    const svg = fixture(JSON.stringify(near));
    const d = (): string | null | undefined => svg.querySelector('g.oak-edge path')?.getAttribute('d');
    const route = LiveRoute.read(svg);
    route?.schedule(new Set(['b']), 0, 2);
    frames[0]?.(0);
    expect(d()).toBe(at(now(plain)));
    vi.advanceTimersByTime(200);
    expect(d()).toBe(at(now(near)));
    route?.restore();
    vi.advanceTimersByTime(200);
    expect(d()).toBe(DRAWN);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});

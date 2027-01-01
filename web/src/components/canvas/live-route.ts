import { z } from 'zod';
import { routeDrawing } from 'oak-format/engine/render/corner-loops.js';
import { boxAround, center, overlaps, roundedPathData, type Point } from 'oak-format/engine/render/geometry.js';
import { shortenLine, type LineEnd } from 'oak-format/engine/render/line-ends.js';
import { rustReady } from 'oak-format/engine/render/rust-module.js';
import { portPoint, type LaidEdge, type LayoutEdgeIn, type RouteContext, type Side, type TidyRoom } from 'oak-format/engine/render/route.js';
import { footprint, turnIn, type Turn, type Turns } from 'oak-format/engine/render/turn.js';
import { TurnsSchema } from 'oak-format/engine/render/turned.js';
import type { Straights } from './snap';
import { placeDrawnAt } from './drawn-edges';
import { pathPoints } from './edge-geometry';
import { PointSchema } from '../../api/schemas';
import { CLS, SEL } from './svg-names';
import { resetTransform, shifted } from './shifted';

const SizeSchema = z.object({ width: z.number(), height: z.number() });
const BoxSchema = SizeSchema.extend({ x: z.number(), y: z.number() });
type Box = z.infer<typeof BoxSchema>;
const SideSchema = z.enum(['top', 'right', 'bottom', 'left']);
const TidyRoomSchema = z.object({
  frames: z.array(BoxSchema).optional(),
  titles: z.array(BoxSchema).optional(),
  fixed: z.array(z.string()).optional(),
  outlines: TurnsSchema.optional(),
}) satisfies z.ZodType<TidyRoom>;
const RouteContextSchema = z.object({
  edges: z.array(
    z.object({
      id: z.string(),
      from: z.string(),
      to: z.string(),
      label: SizeSchema.optional(),
      route: z.enum(['ortho', 'curved', 'straight']).optional(),
      via: z.array(PointSchema).optional(),
      exit: SideSchema.optional(),
      enter: SideSchema.optional(),
      exitAt: z.number().optional(),
      enterAt: z.number().optional(),
      labelAt: z.number().optional(),
      clear: z.literal(true).optional(),
      side: z.number().optional(),
      loop: z.number().optional(),
    } satisfies Record<keyof LayoutEdgeIn, z.ZodType>),
  ),
  leaves: z.record(z.string(), BoxSchema),
  obstacles: z.array(z.object({ box: BoxSchema, members: z.array(z.string()) })),
  centered: z.array(z.string()),
  turns: TurnsSchema.optional(),
  tidy: TidyRoomSchema.optional(),
}) satisfies z.ZodType<RouteContext>;

/** A text pinned to one end of an edge (class multiplicities, `g.oak-ecard`): it follows that end point. */
interface EndText {
  el: SVGElement;
  transform: string | null;
  atStart: boolean;
  end: Point;
}

interface PathView {
  el: SVGPathElement;
  d: string;
  /** What a wide line stops short of the two boxes, to leave its heads and their borders in sight. */
  short: { start: LineEnd; end: LineEnd } | undefined;
}

interface EdgeView {
  paths: PathView[];
  /** Its bends have no round corners. */
  square: boolean;
  label: { el: SVGGElement; x: number; y: number; transform: string | null } | undefined;
  ends: EndText[];
}

const isLevel = (side: Side | undefined): boolean => side === undefined || side === 'left' || side === 'right';
const isUpright = (side: Side | undefined): boolean => side === undefined || side === 'top' || side === 'bottom';
/** Where a line touches a box: at its port, or else in the middle. */
const endAt = (box: Box, side: Side | undefined, along: number | undefined, turn: Turn | undefined): Point => (side !== undefined && along !== undefined ? portPoint(box, side, along, turn) : center(box));

const EMPTY = '__empty';
/** The box of an arrow's label is drawn this much wider than its text on each side. */
const ARROW_LABEL_PAD = 2;

/** Less than this is the rounding of the drawing. */
const MIN_SHORT = 0.5;

function pathView(el: SVGPathElement, full: readonly Point[]): PathView {
  const d = el.getAttribute('d') ?? '';
  const drawn = pathPoints(d);
  const gap = (a: Point | undefined, b: Point | undefined): number => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0);
  const [start, end] = [gap(drawn[0], full[0]), gap(drawn.at(-1), full.at(-1))];
  return { el, d, short: Math.max(start, end) < MIN_SHORT ? undefined : { start: { back: start, under: 0 }, end: { back: end, under: 0 } } };
}

const isSquare = (d: string): boolean => !d.includes('Q') && pathPoints(d).length > 2;
const pathOf = (points: Point[], { square }: EdgeView): string => roundedPathData(points, square ? 0 : undefined);

export function readContext(svg: SVGSVGElement, meta: typeof CLS.route | typeof CLS.arrows = CLS.route): RouteContext | undefined {
  const raw = svg.querySelector(`metadata.${meta}`)?.textContent;
  if (!raw) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const parsed = RouteContextSchema.safeParse(json);
  if (!parsed.success) return undefined;
  if (meta === CLS.arrows) return parsed.data;
  const { edges, tidy } = parsed.data;
  return {
    ...parsed.data,
    edges: edges.map((edge) => ({ ...edge, id: idNow(svg, edge.id) })),
    ...(tidy?.fixed ? { tidy: { ...tidy, fixed: tidy.fixed.map((id) => idNow(svg, id)) } } : {}),
  };
}

/** The id of a connection in the data of the router, with the place that it has now; one that is gone has none. */
function idNow(svg: SVGSVGElement, id: string): string {
  const place = Number(id.slice(1));
  return Number.isInteger(place) ? `e${placeDrawnAt(svg, place) ?? `-gone-${place}`}` : id;
}

// A piece that is dragged cannot wait for the module of the engine, so it is made ready before.
void rustReady();

type Router = (ctx: RouteContext) => ReadonlyMap<string, LaidEdge>;

/** The router of a drawing, which depends on its kind and on whether its file has a `format`. The free arrows have no kind. */
const routerOf = (svg: SVGSVGElement, kind = svg.getAttribute('data-oak')): Router => (ctx) => routeDrawing(ctx, kind, svg.hasAttribute('data-format'));

function endTexts(cards: readonly Element[], points: readonly Point[]): EndText[] {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return [];
  return cards.flatMap((card) => [...card.querySelectorAll<SVGElement>('text')]).map((el) => {
    const p = { x: Number(el.getAttribute('x')), y: Number(el.getAttribute('y')) };
    const atStart = Math.hypot(p.x - first.x, p.y - first.y) <= Math.hypot(p.x - last.x, p.y - last.y);
    return { el, transform: el.getAttribute('transform'), atStart, end: atStart ? first : last };
  });
}

/** The pieces of a kind by the place of their connection. */
function byPlace<T extends Element>(svg: SVGSVGElement, selector: string): ReadonlyMap<string, T[]> {
  const found = new Map<string, T[]>();
  for (const el of svg.querySelectorAll<T>(selector)) {
    const place = el.getAttribute('data-index');
    if (place === null) continue;
    const others = found.get(place);
    if (others) others.push(el);
    else found.set(place, [el]);
  }
  return found;
}

type Edge = RouteContext['edges'][number];

/** The last look at the lines can take many frames: while the pointer moves they go without it, unless it is known to fit in this. */
const TIDY_BUDGET_MS = 6;
/** The pointer rests after this long, and then the lines get that look. */
const REST_MS = 120;
/** A look that takes longer than this is felt when the pointer moves again: the drop does it. */
const REST_BUDGET_MS = 50;
/** With more lines than these it always takes longer. */
const MOST_TIDY_EDGES = 12;

const passes = (points: readonly Point[], room: Box): boolean => points.slice(1).some((p, i) => overlaps(boxAround([points[i] ?? p, p]), room));

/**
 * Re-routes, in the browser and with the same router and inputs the server uses, the edges of the nodes being dragged.
 * Only those edges change, and in a turn also the ones that a turned body covers; the edges that share their end nodes join the routing (so the ends spread on each side as on
 * the server) but keep their drawn path. The rest wait for the drop. In a drag, updates run at most once per frame.
 */
export class LiveRoute {
  private frame: number | undefined;
  private latest: ((isQuick: boolean) => void) | undefined;
  private rest: ReturnType<typeof setTimeout> | undefined;
  private onRest: (() => void) | undefined;
  /** The lines before the turn, without the last look: it is to know which ones a body covers. */
  private drawn: ReadonlyMap<string, LaidEdge> | undefined;
  /** What the last look at the lines took the last time. */
  private tidyMs: number | undefined;
  /** Edges of other elements that a turn has moved out of the way. */
  private readonly aside = new Set<string>();

  private constructor(
    private readonly ctx: RouteContext,
    private readonly views: Map<string, EdgeView>,
    private readonly routed: Router,
    /** The free arrows tied to elements, routed apart as the server does. */
    private readonly arrows?: LiveRoute,
  ) {}

  /** The connections of the drawing and its tied arrows; undefined when it has neither. */
  static read(svg: SVGSVGElement): LiveRoute | undefined {
    const arrows = LiveRoute.readArrows(svg);
    const ctx = readContext(svg);
    if (!ctx) return arrows;
    const views = new Map<string, EdgeView>();
    const [lines, labels, cards] = [byPlace(svg, SEL.edge), byPlace<SVGGElement>(svg, SEL.label), byPlace(svg, SEL.card)];
    for (const e of ctx.edges) {
      const index = e.id.slice(1);
      const g = lines.get(index)?.[0];
      if (!g) continue;
      const lab = labels.get(index)?.[0];
      const hit = g.querySelector(`path.${CLS.hit}`)?.getAttribute('d') ?? '';
      const full = pathPoints(hit);
      views.set(e.id, {
        square: isSquare(hit),
        paths: [...g.querySelectorAll('path')].map((el) => pathView(el, full)),
        label: lab ? { el: lab, x: Number(lab.dataset.x), y: Number(lab.dataset.y), transform: lab.getAttribute('transform') } : undefined,
        // What is pressed goes along the whole line, so its ends are those that the texts were put at.
        ends: endTexts(cards.get(index) ?? [], full),
      });
    }
    return new LiveRoute(ctx, views, routerOf(svg), arrows);
  }

  private static readArrows(svg: SVGSVGElement): LiveRoute | undefined {
    const ctx = readContext(svg, CLS.arrows);
    if (!ctx) return undefined;
    const views = new Map<string, EdgeView>();
    for (const e of ctx.edges) {
      const g = svg.querySelector(`${SEL.shape}[data-id="${CSS.escape(e.id)}"]`);
      if (!g) continue;
      const lab = g.querySelector<SVGGElement>('g.oak-arrow-label');
      const [x1, y1, x2, y2] = (g.getAttribute('data-ends') ?? '').split(',').map(Number);
      const full = x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined ? [] : [{ x: x1, y: y1 }, { x: x2, y: y2 }];
      views.set(e.id, {
        square: e.route !== 'curved',
        paths: [...g.querySelectorAll<SVGPathElement>('path.sh-body')].map((el) => pathView(el, full)),
        label: lab ? { el: lab, x: Number(lab.dataset.x) + ARROW_LABEL_PAD, y: Number(lab.dataset.y), transform: lab.getAttribute('transform') } : undefined,
        ends: [],
      });
    }
    return new LiveRoute(ctx, views, routerOf(svg, null));
  }

  /** Like update, on the next animation frame, with the latest offset when several moves come in one frame. `onRest`: when nothing else moves for a while. */
  schedule(moved: Set<string>, dx: number, dy: number, onRest?: () => void): void {
    this.onRest = onRest;
    this.later((isQuick) => this.update(moved, dx, dy, isQuick));
  }

  /** Like turn, on the next animation frame. */
  scheduleTurn(turns: ReadonlyMap<string, Turn | undefined>): void {
    this.later((isQuick) => this.turn(turns, isQuick));
  }

  private later(run: (isQuick: boolean) => void): void {
    this.latest = run;
    clearTimeout(this.rest);
    this.frame ??= requestAnimationFrame(() => this.flush());
  }

  /** Runs now an update scheduled for the next frame. */
  flush(): void {
    const run = this.latest;
    this.cancel();
    if (!run) return;
    const ms = this.slowest();
    const isQuick = ms === undefined || ms > TIDY_BUDGET_MS;
    run(isQuick);
    const { onRest } = this;
    const isRough = isQuick && this.canTidy() && (ms ?? 0) <= REST_BUDGET_MS;
    if (!isRough && !onRest) return;
    this.rest = setTimeout(() => {
      if (isRough) run(false);
      onRest?.();
    }, REST_MS);
  }

  private canTidy(): boolean {
    const { tidy, edges } = this.ctx;
    if (tidy && edges.length > MOST_TIDY_EDGES) return false;
    return tidy !== undefined || this.arrows?.canTidy() === true;
  }

  private slowest(): number | undefined {
    const known = [this.tidyMs, this.arrows?.slowest()].filter((ms) => ms !== undefined);
    return known.length > 0 ? Math.max(...known) : undefined;
  }

  /** Drops an update scheduled for the next frame, or for when the pointer rests. */
  cancel(): void {
    clearTimeout(this.rest);
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    this.latest = undefined;
  }

  /** `moved` holds node ids and, for a zone drag, the zone ids (their empty placeholders move too). `isQuick`: without the last look at the lines. */
  update(moved: Set<string>, dx: number, dy: number, isQuick = false): void {
    this.arrows?.update(moved, dx, dy, isQuick);
    const shifted = (id: string): boolean => moved.has(id) || (id.endsWith(EMPTY) && moved.has(id.slice(0, -EMPTY.length)));
    const leaves: RouteContext['leaves'] = {};
    for (const [id, b] of Object.entries(this.ctx.leaves)) leaves[id] = shifted(id) ? { ...b, x: b.x + dx, y: b.y + dy } : b;
    const obstacles = this.ctx.obstacles.map((o) =>
      o.members.length > 0 && o.members.every(shifted) ? { ...o, box: { ...o.box, x: o.box.x + dx, y: o.box.y + dy } } : o,
    );
    this.relay(shifted, { leaves, obstacles, ...(isQuick ? {} : this.roomWith(shifted, dx, dy)) }, isQuick);
  }

  /** The frames, and their titles, that go with all that they hold. */
  private roomWith(shifted: (id: string) => boolean, dx: number, dy: number): Pick<RouteContext, 'tidy'> {
    const { tidy, leaves } = this.ctx;
    if (!tidy?.frames) return {};
    const holds = (frame: Box, box: Box): boolean => overlaps(boxAround([center(box)]), frame);
    const gone = tidy.frames.filter((frame) => {
      const inside = Object.entries(leaves).filter(([, box]) => holds(frame, box));
      return inside.length > 0 && inside.every(([id]) => shifted(id));
    });
    if (gone.length === 0) return {};
    const moved = (box: Box): Box => ({ ...box, x: box.x + dx, y: box.y + dy });
    return {
      tidy: {
        ...tidy,
        frames: tidy.frames.map((frame) => (gone.includes(frame) ? moved(frame) : frame)),
        ...(tidy.titles ? { titles: tidy.titles.map((title) => (gone.some((frame) => holds(frame, title)) ? moved(title) : title)) } : {}),
      },
    };
  }

  /** The elements in `turns` get that turn, or none, around their centre. */
  turn(turns: ReadonlyMap<string, Turn | undefined>, isQuick = false): void {
    this.arrows?.turn(turns, isQuick);
    const all: Turns = { ...this.ctx.turns };
    for (const [id, turn] of turns) {
      if (turn) all[id] = turn;
      else delete all[id];
    }
    const rooms = [...turns.keys()].flatMap((id) => {
      const box = Object.hasOwn(this.ctx.leaves, id) ? this.ctx.leaves[id] : undefined;
      return box ? [footprint(box, turnIn(all, id))] : [];
    });
    this.drawn ??= this.lay(this.ctx, true);
    for (const [id, laid] of this.drawn) if (rooms.some((room) => passes(laid.points, room))) this.aside.add(id);
    this.relay((id) => turns.has(id), { turns: all }, isQuick);
  }

  private lay(ctx: RouteContext, isQuick: boolean): ReadonlyMap<string, LaidEdge> {
    if (!ctx.tidy) return this.routed(ctx);
    if (isQuick) {
      const { tidy: _tidy, ...rest } = ctx;
      return this.routed(rest);
    }
    const start = performance.now();
    const laid = this.routed(ctx);
    this.tidyMs = performance.now() - start;
    return laid;
  }

  /** Lays again the edges that touch what changed. */
  private relay(affected: (id: string) => boolean, now: Partial<RouteContext>, isQuick: boolean): void {
    const touches = (e: Edge): boolean => affected(e.from) || affected(e.to) || this.aside.has(e.id);
    const changed = this.ctx.edges.filter(touches);
    if (changed.length === 0) return;
    const ends = new Set(changed.flatMap((e) => [e.from, e.to]));
    // The last look puts each line beside all the others; without it only those that share a box count.
    const isWhole = !isQuick && this.ctx.tidy !== undefined;
    const edges = isWhole ? this.ctx.edges : this.ctx.edges.filter((e) => touches(e) || ends.has(e.from) || ends.has(e.to));
    const laidOut = this.lay({ ...this.ctx, ...now, edges }, isQuick);
    for (const e of changed) {
      const laid = laidOut.get(e.id);
      const view = this.views.get(e.id);
      if (!view || !laid || laid.points.length < 2) continue;
      const whole = pathOf(laid.points, view);
      for (const { el, short } of view.paths) el.setAttribute('d', short ? pathOf(shortenLine(laid.points, short.start, short.end).points, view) : whole);
      if (view.label && laid.label) view.label.el.setAttribute('transform', shifted(view.label.transform, laid.label.x - view.label.x, laid.label.y - view.label.y));
      const first = laid.points[0];
      const last = laid.points[laid.points.length - 1];
      for (const t of view.ends) {
        const p = t.atStart ? first : last;
        if (p) t.el.setAttribute('transform', shifted(t.transform, p.x - t.end.x, p.y - t.end.y));
      }
    }
  }

  /** Puts here the lines of another drawing of the same diagram, which has the boxes where they are seen now. */
  showLines(next: SVGSVGElement): void {
    const drawn = LiveRoute.read(next);
    if (drawn) this.copy(drawn);
  }

  private copy(drawn: LiveRoute): void {
    if (drawn.arrows) this.arrows?.copy(drawn.arrows);
    for (const [id, { paths, label, ends }] of this.views) {
      const other = drawn.views.get(id);
      // The dashes of what is selected are only in the drawing on screen: they go over the line.
      const [own, dashes] = [false, true].map((isDash) => paths.filter(({ el }) => el.classList.contains(CLS.march) === isDash)) as [PathView[], PathView[]];
      if (!other || other.paths.length !== own.length) continue;
      for (const [i, { el }] of own.entries()) el.setAttribute('d', other.paths[i]?.d ?? '');
      const line = own.find(({ el }) => !el.classList.contains(CLS.hit))?.el.getAttribute('d');
      if (line) for (const { el } of dashes) el.setAttribute('d', line);
      if (label && other.label) label.el.setAttribute('transform', shifted(label.transform, other.label.x - label.x, other.label.y - label.y));
      for (const [i, { el, transform }] of ends.entries()) {
        const text = other.ends[i]?.el;
        const by = (axis: 'x' | 'y'): number => Number(text?.getAttribute(axis)) - Number(el.getAttribute(axis));
        if (text) el.setAttribute('transform', shifted(transform, by('x'), by('y')));
      }
    }
  }

  /** How much the pieces in `moved` must go, along each axis, for each of their lines to other pieces to be straight. */
  straights(moved: ReadonlySet<string>): Straights {
    const { edges, leaves, turns } = this.ctx;
    const out: Straights = { x: [], y: [] };
    const bodies = new Map(Object.entries(leaves));
    for (const { from, to, exit, enter, exitAt, enterAt, route, via } of edges) {
      const [a, b] = [bodies.get(from), bodies.get(to)];
      if (!a || !b || moved.has(from) === moved.has(to) || (via?.length ?? 0) > 0 || (route ?? 'ortho') !== 'ortho') continue;
      if ((exitAt === undefined && enterAt === undefined) || turnIn(turns, from)?.angle || turnIn(turns, to)?.angle) continue;
      const [p, q] = [endAt(a, exit, exitAt, turnIn(turns, from)), endAt(b, enter, enterAt, turnIn(turns, to))];
      const axis = isLevel(exit) && isLevel(enter) ? 'y' : isUpright(exit) && isUpright(enter) ? 'x' : undefined;
      if (!axis) continue;
      const [own, other] = moved.has(from) ? [p, q] : [q, p];
      out[axis].push({ by: other[axis] - own[axis], own, other });
    }
    return out;
  }

  restore(): void {
    this.cancel();
    this.arrows?.restore();
    this.aside.clear();
    for (const view of this.views.values()) {
      for (const p of view.paths) p.el.setAttribute('d', p.d);
      if (view.label) resetTransform(view.label.el, view.label.transform);
      for (const t of view.ends) resetTransform(t.el, t.transform);
    }
  }
}

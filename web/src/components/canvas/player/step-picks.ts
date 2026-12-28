import type { PieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { sendAlong, type Call } from './edit-action';
import type { StepElements } from './step-elements';
import { retimedStep, splitOf, tripsOf, withPause, withTrips } from './step-times';

/* The steps that a person makes by pressing the boxes, one after another. */

/** How long the box of a new step stays in sight. */
export const NEW_PAUSE_MS = 600;

/** Where the packets are when a step ends. */
function endsOf({ ids = [], actions = [] }: AnimateStep): string[] {
  const arrived = actions.flatMap((action) => (action.do === 'send' ? action.path.slice(-1) : []));
  return [...new Set([...arrived, ...ids])];
}

/** The ways by which a packet comes to each box from the step before: along an arrow first, else back through one. */
export function waysTo(ids: readonly string[], before: AnimateStep | undefined, index: PieceIndex): string[][] {
  const from = before ? endsOf(before) : [];
  return ids.flatMap((to) => {
    const joined = from.filter((id) => id !== to && index.edge(id, to));
    const start = joined.find((id) => !index.edge(id, to)?.reversed) ?? joined[0];
    return start === undefined ? [] : [[start, to]];
  });
}

/** The ways that a step without a packet could have: its own connections, else those from the step before. */
export function waysInto(steps: readonly AnimateStep[], at: number, index: PieceIndex): string[][] {
  const { ids = [], edges = [] } = steps[at] ?? {};
  return edges.length > 0 ? edges.map(({ from, to }) => [from, to]) : waysTo(ids, steps[at - 1], index);
}

/** What was pressed, as the boxes where the step ends and how the packets come to them. */
function arrivals({ ids = [], edges = [] }: StepElements, before: AnimateStep | undefined, index: PieceIndex): { ids: string[]; ways: string[][] } {
  if (edges.length === 0) return { ids: [...ids], ways: waysTo(ids, before, index) };
  const from = before ? endsOf(before) : [];
  const ways = edges.map((edge) => (from.includes(edge.to) && !from.includes(edge.from) ? [edge.to, edge.from] : [edge.from, edge.to]));
  return { ids: ways.flatMap((way) => way.slice(-1)), ways };
}

interface Pressed {
  steps: readonly AnimateStep[];
  found: StepElements;
  /** It goes in the last step, and not in a new one. */
  isTogether: boolean;
  /** Only what the actions say moves: the boxes come with their packet. */
  isScene: boolean;
  index: PieceIndex;
  definitions: Definitions;
}

/** The calls that write a press; none when it is in the step already. */
export function callsFor({ steps, found, isTogether, isScene, index, definitions }: Pressed): Call[] {
  const at = steps.length - 1;
  const last = steps[at];
  const write = (args: Extract<Call, { name: 'animation_edit' }>['args']): Call => ({ name: 'animation_edit', args });

  if (!isTogether || !last) {
    if (!isScene) return [write({ action: 'add_step', ...found })];
    const { ids, ways } = arrivals(found, last, index);
    const { defines, sends } = sendAlong(ways, definitions);
    const step = { ids, actions: sends };
    const { holdMs } = withPause(step, NEW_PAUSE_MS, definitions);
    return [...defines, write({ action: 'add_step', ids, ...(sends.length > 0 ? { actions: sends } : {}), ...(holdMs === null ? {} : { holdMs }) })];
  }

  const known = last.ids ?? [];
  if (!isScene) {
    const fresh = (found.ids ?? []).filter((id) => !known.includes(id));
    return fresh.length === 0 ? [] : [write({ action: 'update_step', at, ids: [...known, ...fresh], ...(found.edges ? { edges: [...(last.edges ?? []), ...found.edges] } : {}) })];
  }
  const { ids, ways } = arrivals(found, steps[at - 1], index);
  const fresh = ids.filter((id) => !known.includes(id));
  if (fresh.length === 0) return [];
  const { defines, sends } = sendAlong(ways.filter((way) => fresh.includes(way.at(-1) ?? '')), definitions);
  const [trip] = tripsOf(last, definitions);
  // They leave and arrive with the packet that is there already.
  const together = sends.map((send) => ({ ...send, ...(trip?.delayMs === undefined ? {} : { delayMs: trip.delayMs }), ...(trip ? { overMs: splitOf(last, definitions).travelMs } : {}) }));
  const times = trip ? { holdMs: last.holdMs ?? null, actions: [...together, ...(last.actions ?? [])] } : withTrips(last, together, definitions);
  const next = retimedStep(last, times);
  return [...(sends.length > 0 ? defines : []), write({ action: 'update_step', at, ids: [...known, ...fresh], holdMs: times.holdMs, ...(next.actions?.length ? { actions: next.actions } : {}) })];
}

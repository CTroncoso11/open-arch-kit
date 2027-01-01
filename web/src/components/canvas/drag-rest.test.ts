// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { hit, stage, type Stage } from './canvas-fixture';
import { applyFocusFor } from './focus-motion';
import { finishGesture, moveGesture, planFor, restoreGesture, startGesture, type Gesture } from './gestures';
import { setActiveCanvas } from './registry';

const { preview } = vi.hoisted(() => ({ preview: vi.fn() }));
vi.mock('../../drawing/index', () => ({ drawing: { preview, convert: vi.fn(), sheet: vi.fn(), start: vi.fn() }, afterFirstPaint: vi.fn() }));

setupDom();

const DOC: JsonObject = {
  type: 'flow',
  nodes: ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id.toUpperCase() })),
  edges: [{ from: 'a', to: 'b', label: 'pide' }, { from: 'a', to: 'c' }, { from: 'b', to: 'd' }, { from: 'c', to: 'd' }],
  positions: { a: { x: 0, y: 100 }, b: { x: 300, y: 0 }, c: { x: 300, y: 200 }, d: { x: 600, y: 100 } },
};
const draw = async (text: string): Promise<string> => (await renderDiagram(readDiagram(JSON.parse(text)).spec, { editor: true })).svg;
const linesOf = (svg: Element): (string | null)[] => [...svg.querySelectorAll('.oak-edge path:not(.oak-march)')].map((el) => el.getAttribute('d'));
const at = (target: Element, x: number, y: number) => ({ target, clientX: x, clientY: y, shiftKey: false, altKey: true });

let st: Stage;
let asked: string[];
const wait = (ms: number): Promise<void> => new Promise((next) => setTimeout(next, ms));
/** Until the worker has been asked for what the drop leaves, and its answer has been used. */
async function rest(): Promise<void> {
  const live = (): number => preview.mock.calls.findIndex((call) => call[4] === 'live');
  await vi.waitFor(() => expect(live()).toBeGreaterThan(-1), 10_000);
  await Promise.race([preview.mock.results[live()]?.value, wait(50)]);
  await wait(20);
}

function dragB(x: number, y: number): Gesture {
  const plan = planFor(st.svg, at(hit(st.svg, 'g.oak-node[data-id="b"] rect'), 310, 10));
  const g = plan && startGesture(st.svg, plan);
  if (!g) throw new Error('no gesture');
  moveGesture(st.svg, g, at(st.svg, 310 + x, 10 + y));
  return g;
}

beforeEach(async () => {
  asked = [];
  preview.mockReset();
  preview.mockImplementation(async (_file: string, text: string, _page: unknown, _signal: unknown, use: string) => {
    if (use === 'live') asked.push(text);
    return { html: await draw(text) };
  });
  const body = /^<svg[^>]*>([\s\S]*)<\/svg>/.exec((await draw(JSON.stringify(DOC))).trim())?.[1] ?? '';
  st = stage(DOC, body);
});
afterEach(() => setActiveCanvas(undefined));

describe('a drag that rests', () => {
  it('shows the lines that the drop leaves, and asks for them only once', async () => {
    const before = linesOf(st.svg);
    applyFocusFor(st.svg, { kind: 'node', ids: ['b'] });
    const g = dragB(20, 340);
    await rest();
    const seen = linesOf(st.svg);
    const dashed = [...st.svg.querySelectorAll('.oak-march')].map((el) => [el.getAttribute('d'), el.parentElement?.querySelector('path')?.getAttribute('d')]);
    expect(dashed).toHaveLength(2);
    for (const [dashes, line] of dashed) expect(dashes).toBe(line);
    expect(asked).toHaveLength(1);
    expect(seen).not.toEqual(before);
    // The hand trembles, and the grid keeps the piece where it is.
    moveGesture(st.svg, g, at(st.svg, 330, 350));
    await wait(250);
    expect(asked).toHaveLength(1);
    finishGesture(st.svg, g);
    document.body.innerHTML = await draw(useDoc.getState().text);
    expect(seen).toEqual(linesOf(document.body));
  });

  it('puts all the lines back on cancel, also those of the other boxes', async () => {
    const before = linesOf(st.svg);
    const g = dragB(20, 340);
    await rest();
    restoreGesture(st.svg, g);
    expect(linesOf(st.svg)).toEqual(before);
  });

  it('leaves out an answer that comes when the hand has gone on', async () => {
    let arrive = (): void => undefined;
    const late = new Promise<void>((next) => (arrive = next));
    preview.mockImplementation(async (_file: string, text: string) => late.then(async () => ({ html: await draw(text) })));
    const g = dragB(20, 340);
    await rest();
    moveGesture(st.svg, g, at(st.svg, 310 - 60, 10 + 400));
    await new Promise((next) => requestAnimationFrame(next));
    const now = linesOf(st.svg);
    arrive();
    await wait(40);
    expect(linesOf(st.svg)).toEqual(now);
    restoreGesture(st.svg, g);
  });

  it('shows nothing of a drawing with the boxes in other places', async () => {
    const other = await draw(JSON.stringify({ ...DOC, positions: { ...(DOC.positions as JsonObject), d: { x: 900, y: 500 } } }));
    preview.mockResolvedValue({ html: other });
    const g = dragB(20, 340);
    await rest();
    const last = linesOf(new DOMParser().parseFromString(other, 'text/html').body);
    expect(linesOf(st.svg).at(-1)).not.toBe(last.at(-1));
    restoreGesture(st.svg, g);
  });
});

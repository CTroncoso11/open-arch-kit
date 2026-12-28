import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Analysis, Problem } from 'oak-format/engine/analysis/types.js';
import { SpecError } from 'oak-format/engine/failure.js';
import { noFileRefs } from './diagram-ref.js';
import { drawPreview, ProblemsError, type SourcePreview } from './draw-preview.js';
import { drawSource, sheetOf } from './draw-source.js';
import { loadSource } from './source.js';
import { ENGINE_EXAMPLES } from './test-utils/engine-package.js';

const FILE = 'a.oak';
const RIGHT = 'flow right\na "A"\nb "B"\na -> b\n';
const BROKEN = 'flow right\na "A"\nb "B"\na -> ghost\na -> b: yes\n';
const GHOST: Problem = { line: 4, col: 6, endCol: 11, message: 'No existe «ghost».', path: 'edges.0.to', fixes: [{ kind: 'use', word: 'b', edits: [{ from: 32, to: 37, insert: 'b' }] }] };
const NOTICE: Problem = { line: 1, col: 1, endCol: 5, message: 'aviso', path: '', fixes: [], isNotice: true };
const DRAWABLE = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [{ from: 'a', to: 'b', label: 'yes' }] };

const draw = (text: string, analysis: Analysis, file = FILE): Promise<SourcePreview> => drawPreview({ file, text }, noFileRefs, analysis);

async function refused(work: Promise<unknown>): Promise<ProblemsError> {
  const err = await work.then(() => undefined, (caught: unknown) => caught);
  if (!(err instanceof ProblemsError)) throw new Error(`Expected problems, got ${String(err)}`);
  return err;
}

const todayErrors = async (text: string, file = FILE): Promise<SpecError> => {
  const err = await drawSource({ file, text }, noFileRefs).catch((caught: unknown) => caught);
  if (!(err instanceof SpecError)) throw new Error('Expected an error');
  return err;
};

describe('a text without errors', () => {
  it('is drawn as always, with its notices', async () => {
    const today = await drawSource({ file: FILE, text: RIGHT }, noFileRefs);
    const out = await draw(RIGHT, { problems: [NOTICE], drawable: loadSource(RIGHT, 'oak').data });
    expect(out).toEqual({ ...today, problems: [NOTICE] });
    expect(await draw(RIGHT, { problems: [] })).toEqual({ ...today, problems: [] });
  });

  it('says on its place an error that only the drawing finds, read before or not', async () => {
    const today = await todayErrors(BROKEN);
    expect(today.diagnostics).toHaveLength(1);
    for (const analysis of [{ problems: [NOTICE] }, { problems: [NOTICE], drawable: loadSource(BROKEN, 'oak').data }]) {
      const err = await refused(draw(BROKEN, analysis));
      expect(err.message).toBe(today.message);
      expect(err.problems).toEqual([NOTICE, ...today.diagnostics.map((d) => ({ ...d, fixes: [] }))]);
    }
  });

  it('keeps an error without a place as it is', async () => {
    const text = '{"type":"pages","pages":[{"id":"p","name":"P","diagram":{"file":"x.json"}}]}';
    const today = await drawSource({ file: 'a.json', text }, noFileRefs).catch((err: unknown) => err);
    await expect(draw(text, { problems: [] }, 'a.json')).rejects.toEqual(today);
  });
});

describe('a text with errors', () => {
  it('is drawn without its wrong part, and says it', async () => {
    const out = await draw(BROKEN, { problems: [NOTICE, GHOST], drawable: DRAWABLE });
    expect(out).toMatchObject({ isPartial: true, problems: [NOTICE, GHOST], meta: { nodes: 2, edges: 1 } });
    expect(out.html).toContain('yes');
    expect(out.meta.notices?.map(({ message }) => message)).toEqual([NOTICE.message, GHOST.message]);
  });

  it('is of no kind that the canvas edits', async () => {
    const { html } = await draw(BROKEN, { problems: [GHOST], drawable: DRAWABLE });
    expect(html).toContain('<svg');
    expect(html).toContain(' data-oak="partial"');
    expect(html).not.toContain(' data-oak="flow"');
    const chart: unknown = JSON.parse(readFileSync(join(ENGINE_EXAMPLES, 'chart.json'), 'utf8'));
    const drawn = await draw(BROKEN, { problems: [GHOST], drawable: chart });
    expect(drawn.html).toContain('class="legend"');
    expect(drawn.html).not.toMatch(/<svg[^>]* data-oak=/);
  });

  it('is not drawn when nothing of it can be', async () => {
    const err = await refused(draw(BROKEN, { problems: [NOTICE, GHOST] }));
    expect(err.problems).toEqual([NOTICE, GHOST]);
    expect(err.diagnostics).toEqual([GHOST]);
  });

  it('adds what the drawing of the rest throws, once and in the order of the text', async () => {
    const first: Problem = { line: 1, col: 6, endCol: 11, message: 'otro', path: 'direction', fixes: [] };
    const last: Problem = { line: 5, col: 1, endCol: 2, message: 'otro más', path: '', fixes: [] };
    const drawable = loadSource(BROKEN, 'oak').data;
    const [thrown] = (await todayErrors(BROKEN)).diagnostics;
    const err = await refused(draw(BROKEN, { problems: [first, last], drawable }));
    expect(err.problems).toEqual([first, { ...thrown, fixes: [] }, last]);
    expect((await refused(draw(BROKEN, { problems: [GHOST], drawable }))).problems).toEqual([GHOST]);
  });

  it('is never exported', async () => {
    await expect(sheetOf({ file: FILE, text: BROKEN }, noFileRefs, false)).rejects.toBeInstanceOf(SpecError);
  });
});

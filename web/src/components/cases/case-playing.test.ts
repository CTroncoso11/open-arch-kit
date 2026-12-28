// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { runJob } from '../../drawing/run-job';
import { fileWith, withCase, type SourceText } from '../../export/variant';
import { withEditedSteps } from '../canvas/player/edited-case';
import { STEPS, withSteps } from './cases-fixture';

const [ASK = {}, ANSWER = {}] = STEPS.flatMap(({ actions }) => actions as JsonObject[]);
const DOC: JsonObject = {
  ...withSteps(STEPS),
  scenarios: [
    {
      id: 'buena',
      data: { stock: 3, total: 90, nota: 'x' },
      seen: { stock: { on: 'api' }, total: { travels: true } },
      steps: [{ actions: [{ ...ASK, then: [{ do: 'value', data: 'stock', to: 2 }] }] }, { actions: [ANSWER] }],
    },
    { id: 'quieta', data: { stock: 7 }, seen: { stock: { on: 'web' } }, steps: [] },
  ],
};

async function drawn(source: SourceText, format: 'svg' | 'svg-animated'): Promise<string[]> {
  const done = await runJob({ kind: 'sheet', ...source, fileRefs: 'refuse', format, options: format === 'svg' ? {} : { motion: 'scene' } });
  if (done.type !== 'done' || done.result.kind !== 'sheet') throw new Error(JSON.stringify(done));
  const file = new DOMParser().parseFromString(done.result.svg, 'image/svg+xml');
  return [...file.querySelectorAll('text')].map((el) => el.textContent ?? '').filter((said) => /^(?:stock|total|nota) /.test(said));
}
const inPlace = (id: string): SourceText => fileWith('tienda.oak', DOC, undefined, (diagram) => withEditedSteps(diagram, { kind: 'case', id }));

describe('the data of a case while it plays', () => {
  it.each<[string, SourceText]>([
    ['in the drawing that is edited', inPlace('buena')],
    ['in what is exported', withCase('tienda.oak', DOC, undefined, 'buena')],
  ])('are seen %s, with what they change to and with the packets', async (_name, source) => {
    const said = await drawn(source, 'svg-animated');
    expect(new Set(said)).toEqual(new Set(['stock 3', 'stock 2', 'total 90']));
  });

  it('stay out of the still drawing, and of the animation of the diagram', async () => {
    const text = JSON.stringify(DOC);
    expect(await drawn({ file: 'tienda.json', text }, 'svg')).toEqual([]);
    expect(await drawn({ file: 'tienda.json', text }, 'svg-animated')).toEqual([]);
  });

  it('keep the steps of the case as they are, for who follows them by their identity', () => {
    const [good] = DOC.scenarios as JsonObject[];
    expect(withEditedSteps(DOC, { kind: 'case', id: 'buena' }).animate).toMatchObject({ loop: false, data: good?.data ?? null, seen: good?.seen ?? null });
    const { animate } = withEditedSteps(DOC, { kind: 'case', id: 'buena' });
    expect((animate as JsonObject).steps).toBe(good?.steps);
  });
});

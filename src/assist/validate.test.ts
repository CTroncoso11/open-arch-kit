import { describe, expect, it } from 'vitest';
import { validateSource } from './validate.js';

const paths = async (text: string): Promise<(string | undefined)[]> => (await validateSource(text, 'oak')).map((d) => d.path);

describe('validateSource', () => {
  it('reports unknown fields and schema errors together, so one repair can fix them all', async () => {
    const text = 'flow right\na "A" [variant: ext]\nb "B" [tech: ext, icon: nope]\na -> b\n';
    expect(await paths(text)).toEqual(['nodes.0.variant', 'nodes.1.tech', 'nodes.1.icon']);
  });

  it('still reports an unknown field when the rest is valid', async () => {
    expect(await paths('flow right\na "A" [variant: ext]\nb "B"\na -> b\n')).toEqual(['nodes.0.variant']);
  });

  it('accepts a valid source', async () => {
    expect(await paths('flow right\na "A" [tech: redis]\nb "B"\na -> b\n')).toEqual([]);
  });

  it('tells all the problems, not only the first ones, with what puts each one right', async () => {
    const problems = await validateSource('architecture\napi "API" [fil: #ff0000]\napi -> nada : x\n', 'oak');
    expect(problems.map(({ line, message, fixes }) => [line, message.includes('fil') || message.includes('nada'), fixes[0]?.kind])).toEqual([
      [2, true, 'use'],
      [3, true, 'create'],
    ]);
  });

  it('a style that does not exist is an error for a new text, and keeps its fix', async () => {
    const [problem] = await validateSource('flow right\na "A" [class: borrado]\n', 'oak');
    expect(problem).toMatchObject({ path: 'nodes.0.class', fixes: [{ kind: 'add', text: 'format 2' }] });
    expect(problem).not.toHaveProperty('isNotice');
  });

  it('reports broken JSON without a second error', async () => {
    expect(await validateSource('{"type":"flow",', 'json')).toHaveLength(1);
  });
});

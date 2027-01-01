import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../templates.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { inlineFormat, openData } from './all-problems.js';
import { tooLong } from './input-limit.js';
import { speakUsually } from '../i18n/request-lang.js';

speakUsually('en');

const asText = (text: string): unknown => ({ name: 'validate', arguments: { text } });

describe('what an app over the internet sends', () => {
  it('is read when it is of the size of a real diagram', () => {
    const twoThousandBoxes = `flow right\n${Array.from({ length: 2000 }, (_, i) => `node n${i} "Paso número ${i} de la compra"`).join('\n')}`;
    for (const text of [twoThousandBoxes, ...TEMPLATES.map(({ content }) => content)]) expect(tooLong(asText(text))).toBeUndefined();
    expect(tooLong(undefined)).toBeUndefined();
  });

  it('is refused when it is made of too many empty values or of long keys', () => {
    for (const value of [[], 1, null]) expect(tooLong({ arguments: { spec: { type: 'flow', nodes: Array.from({ length: 145_000 }, () => value) } } })).toMatch(/80000/);
    expect(tooLong({ arguments: { spec: { ['x'.repeat(400_000)]: 1 } } })).toMatch(/400\d+ letters/);
  });

  it('is answered soon though everything in it is wrong', async () => {
    const start = performance.now();
    const nodes = Array.from({ length: 70_000 }, () => []);
    expect(tooLong({ arguments: { spec: { nodes } } })).toBeUndefined();
    expect(() => openData({ type: 'flow', nodes }).check(checkDiagram)).toThrow(/more problems/);
    expect(performance.now() - start).toBeLessThan(10_000);
  });

  it('is read with a JSON in one line, and with 5000 pieces and their labels', () => {
    const nodes = Array.from({ length: 5000 }, (_, i) => ({ id: `n${i}`, label: `Paso número ${i} de la compra` }));
    expect(tooLong({ arguments: { spec: { type: 'flow', nodes } } })).toBeUndefined();
    expect(tooLong(asText(JSON.stringify({ type: 'flow', nodes: nodes.slice(0, 2000) })))).toBeUndefined();
  });

  it('is refused when it is too long, with what to do', () => {
    expect(tooLong(asText('flow right\n'.repeat(14_000)))).toMatch(/154000 letters.*up to 150000.*divide/i);
    expect(tooLong(asText(`flow right\nnode a "${'x '.repeat(30_000)}"`))).toMatch(/line.*50000/);
    expect(tooLong({ arguments: { spec: { nodes: Array.from({ length: 10 }, () => ({ label: 'x'.repeat(40_000) })) } } })).toMatch(/400068 letters.*up to 300000/);
  });

  it('is measured also where it starts like a picture', () => {
    expect(tooLong({ arguments: { spec: { nodes: [{ label: `<svg ${'x '.repeat(100_000)}` }] } } })).toBeDefined();
  });

  it('is measured fast, however deep it is', () => {
    let deep: unknown = 'x';
    for (let i = 0; i < 200_000; i++) deep = [deep];
    const start = performance.now();
    expect(tooLong(deep)).toMatch(/80000/);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('the format of a text', () => {
  it('is known at once, though it has thousands of empty lines', () => {
    const start = performance.now();
    expect(inlineFormat(`${'\n'.repeat(140_000)}{"type":"flow"}`)).toBe('json');
    expect(inlineFormat(`${'\n'.repeat(140_000)}flow right\nnode a`)).toBe('oak');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

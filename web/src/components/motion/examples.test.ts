import { describe, expect, it } from 'vitest';
import { motionPanelEn } from '../../../../src/i18n/en/motion-panel.ts';
import { motionProblems } from 'oak-format/engine/model/scene/rules.js';
import { EXAMPLES, FIRST_MOTION } from './examples';

describe('the ready animations', () => {
  it('are five, and the file takes them as they are', () => {
    expect(EXAMPLES.map(({ name }) => name)).toEqual(['latido', 'sacudida', 'respiro', 'entrada', 'alarma']);
    for (const { name, motion } of EXAMPLES) expect(motionProblems(name, motion), name).toEqual([]);
    expect(motionProblems('x', FIRST_MOTION)).toEqual([]);
  });

  it('have names that a file takes in English too', () => {
    for (const { name } of Object.values(motionPanelEn.examples)) expect(motionProblems(name, FIRST_MOTION), name).toEqual([]);
  });

  it('come back to where they started, but the one that makes a piece appear', () => {
    const loops = EXAMPLES.filter(({ motion: { frames } }) => {
      const { at: _from, ease: _in, ...first } = frames[0] ?? { at: 0 };
      const { at: _to, ease: _out, ...last } = frames.at(-1) ?? { at: 0 };
      return JSON.stringify(first) === JSON.stringify(last);
    });
    expect(loops).toHaveLength(4);
  });
});

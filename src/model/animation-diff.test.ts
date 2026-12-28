import { describe, expect, it } from 'vitest';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { animationNames, animationWords, diffAnimation } from './animation-diff.ts';

const doc = (more: JsonObject): ReturnType<typeof resolveLook> => resolveLook({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [], ...more });
const steps = (...ids: string[]): JsonObject => ({ steps: ids.map((id) => ({ ids: [id] })) });

describe('the words of a change of the animation', () => {
  it('tell what comes, goes and changes, without names', () => {
    const before = doc({ packets: { old: {}, same: {}, tuned: { size: 1 } }, animate: steps('a') });
    const after = doc({ packets: { post: {}, cred: {}, same: {}, tuned: { size: 2 } }, animate: steps('a', 'b') });
    const diff = diffAnimation(before, after);
    if (!diff) throw new Error('nothing changed');
    expect(animationWords(diff)).toEqual([
      { status: 'added', text: '1 paso nuevo' },
      { status: 'added', text: '2 paquetes de datos nuevos' },
      { status: 'removed', text: '1 paquete de datos se va' },
      { status: 'changed', text: '1 paquete de datos cambia' },
    ]);
    expect(animationNames(diff).join()).toContain('cred');
  });

  it('are none when nothing moves in another way', () => {
    expect(diffAnimation(doc({ animate: steps('a') }), doc({ animate: steps('a') }))).toBeUndefined();
  });
});

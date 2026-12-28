import { describe, expect, it } from 'vitest';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import type { DiagramSpec, RenderedDiagram } from 'oak-format/engine/types.js';
import { movingAlone } from './alone.js';

const NODES = [{ id: 'a' }, { id: 'b' }];
const STEPS = { animate: { steps: [{ actions: [{ do: 'show', on: ['a'] }] }] } };
const DEFINITIONS = {
  motions: { float: { duration: 2000, frames: [{ at: 0, y: 0 }, { at: 50, y: -8 }, { at: 100, y: 0 }] } },
  packets: { mail: { shape: 'dot' } },
};

async function drawn(data: Record<string, unknown>): Promise<{ spec: DiagramSpec; rendered: RenderedDiagram }> {
  const { spec } = readDiagram({ format: 2, type: 'flow', nodes: NODES, edges: [{ from: 'a', to: 'b' }], ...data });
  return { spec, rendered: await renderDiagram(spec, { editor: true }) };
}

describe('what moves while a drawing is edited', () => {
  it('is nothing in a drawing without it, and the drawing is the same object', async () => {
    for (const data of [{}, STEPS]) {
      const { spec, rendered } = await drawn(data);
      expect(movingAlone(spec, rendered)).toBe(rendered);
    }
  });

  it('is the own animation of a piece and what a connection carries, without the steps', async () => {
    const parts = { definitions: DEFINITIONS, nodes: [{ id: 'a', motion: 'float' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', carry: 'mail' }] };
    const { spec, rendered } = await drawn(parts);
    const still = movingAlone(spec, rendered).svg;
    expect(still).toContain('@keyframes oaks-');
    expect(still).toContain('class="oak-packets"');
    const played = await drawn({ ...parts, ...STEPS });
    expect(movingAlone(played.spec, played.rendered).svg).toBe(still);
  });
});

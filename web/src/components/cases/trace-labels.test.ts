// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { overlaps } from 'oak-format/engine/model/edit/placement.js';
import type { Box } from 'oak-format/engine/model/model.js';
import { stage } from '../canvas/canvas-fixture';
import { layer } from '../canvas/overlay';
import { setupDom } from '../../test/setup-dom';
import { drawLabels, placeLabels } from './trace-labels';

setupDom();
afterEach(() => {
  document.body.innerHTML = '';
});

const line = (...points: [number, number][]) => ({ points: points.map(([x, y]) => ({ x, y })), w: 50, h: 19 });

describe('the times beside the arrows', () => {
  it('go beside the line, not over it', () => {
    const [spot] = placeLabels([line([100, 100], [300, 100])], [], [{ a: { x: 100, y: 100 }, b: { x: 300, y: 100 } }]);
    expect(spot && (spot.y + spot.h < 100 || spot.y > 100)).toBe(true);
  });

  it('leave the names and the other labels in sight', () => {
    const over: Box = { x: 100, y: 60, w: 200, h: 38 };
    const [spot, second] = placeLabels([line([100, 100], [300, 100]), line([100, 100], [300, 100])], [over], []);
    expect(spot && overlaps(spot, over)).toBe(false);
    expect(second && spot && overlaps(second, spot)).toBe(false);
    expect(second && overlaps(second, over)).toBe(false);
  });

  it('are drawn in the layer of the editor, and drawn again without the old ones', () => {
    const { svg } = stage();
    drawLabels(svg, [{ edge: 0, text: '40 ms', decides: true }, { edge: 1, text: '90 ms', decides: false }]);
    const seen = (): (string | null)[] => [...layer(svg, 'times').querySelectorAll('text')].map((el) => el.textContent);
    expect(seen()).toEqual(['40 ms', '90 ms']);
    expect(svg.querySelectorAll('.oak-ov [data-decides]')).toHaveLength(1);
    drawLabels(svg, [{ edge: 1, text: '95 ms', decides: true }, { edge: 9, text: '1 ms', decides: true }]);
    expect(seen()).toEqual(['95 ms']);
  });

  it('take the place of the time that the drawing already says, with the name of the line', () => {
    const { svg } = stage();
    const label = svg.querySelector('g.oak-elabel[data-index="0"]');
    const said = (text: string): string | null | undefined => {
      const own = label?.querySelector('text');
      if (own) own.textContent = text;
      drawLabels(svg, [{ edge: 0, text: '45 ms', decides: true }]);
      return layer(svg, 'times').querySelector('text')?.textContent;
    };
    expect(said('40 ms')).toBe('45 ms');
    expect(said('consulta · 40 ms')).toBe('consulta · 45 ms');
    const rect = layer(svg, 'times').querySelector('rect');
    expect(Number(rect?.getAttribute('width'))).toBeGreaterThanOrEqual(42);
    expect(said('consulta')).toBe('45 ms');
  });
});

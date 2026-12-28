// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { EdgePreset } from '../../../../src/model/index.ts';
import { markerSvg } from 'oak-format/engine/render/markers.js';
import { EdgeThumb, MarkerGlyph } from './EdgeThumb';

const preset = (over: Partial<EdgePreset> = {}): EdgePreset => ({
  id: 'test-preset',
  label: 'Prueba',
  family: 'general',
  keywords: ['prueba'],
  ...over,
});

describe('EdgeThumb', () => {
  it('dibuja la línea discontinua y los extremos del preset', () => {
    const { container } = render(<EdgeThumb preset={preset({ edge: { line: 'dashed', start: 'circle', end: 'open' } })} />);
    const svg = container.querySelector('svg');
    expect(svg?.querySelector('path[stroke-dasharray="6 4"]')).not.toBeNull();
    expect(svg?.querySelector('circle')).not.toBeNull();
    const open = markerSvg('open', { x: 32, y: 6, direction: 1, scale: 0.5 });
    const expected = open?.parts[0]?.tag === 'path' ? open.parts[0].d : '';
    expect([...(svg?.querySelectorAll('path') ?? [])].some((p) => p.getAttribute('d') === expected)).toBe(true);
  });

  it('usa la línea y el extremo de la relación antes que los del borde', () => {
    const { container } = render(
      <EdgeThumb preset={preset({ relation: 'implementation', edge: { line: 'dotted', start: 'none', end: 'open' } })} />,
    );
    const svg = container.querySelector('svg');
    expect(svg?.querySelector('path[stroke-dasharray="6 4"]')).not.toBeNull();
    expect(svg?.querySelector('path[stroke-dasharray="1.5 3"]')).toBeNull();
    const start = markerSvg('triangle', { x: 4, y: 6, direction: -1, scale: 0.5 });
    const expected = start?.parts[0]?.tag === 'path' ? start.parts[0].d : '';
    const marker = [...(svg?.querySelectorAll('path') ?? [])].find((p) => p.getAttribute('d') === expected);
    expect(marker?.getAttribute('fill')).toBe('none');
    expect(marker?.getAttribute('stroke')).toBe('currentColor');
  });

  it('pinta los extremos rellenos y huecos con currentColor', () => {
    const hollow = render(<MarkerGlyph marker="diamond" x={10} y={5} direction={1} />);
    const hollowPath = hollow.container.querySelector('path');
    expect(hollowPath?.getAttribute('fill')).toBe('none');
    expect(hollowPath?.getAttribute('stroke')).toBe('currentColor');
    expect(hollowPath?.getAttribute('stroke-width')).toBe('1.2');

    const filled = render(<MarkerGlyph marker="circle-filled" x={10} y={5} direction={1} />);
    const filledCircle = filled.container.querySelector('circle');
    expect(filledCircle?.getAttribute('fill')).toBe('currentColor');
    expect(filledCircle?.getAttribute('stroke')).toBeNull();
  });
});

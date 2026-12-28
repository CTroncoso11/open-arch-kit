// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { FRAME_CSS } from './css';

describe('the free canvas', () => {
  it('hides the title and the legend, but not the one that names the series of a chart', () => {
    const shown = (kind: string): string[] => {
      const doc = document.implementation.createHTMLDocument('');
      doc.body.className = 'oak-free';
      doc.body.innerHTML = `<div class="oak-sheet"><header class="page-header"></header><svg data-oak="${kind}"></svg><div class="legend"></div></div>`;
      const hidden = /\.oak-free \.oak-paper,([^{]+)\{display:none!important\}/.exec(FRAME_CSS)?.[1] ?? '';
      return ['.page-header', '.legend'].filter((s) => !doc.querySelector(s)?.matches(hidden));
    };
    expect(shown('architecture')).toEqual([]);
    expect(shown('chart')).toEqual(['.legend']);
  });
});

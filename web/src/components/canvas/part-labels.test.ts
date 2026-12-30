// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objectAt } from 'oak-format/engine/model/path.js';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { finishLabel, labelDoubleClick, useLabelEdit } from './label-edit';

setupDom();

beforeEach(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
});
afterEach(() => useLabelEdit.getState().set(undefined));

const node = (path: string, [x, y, w, h]: readonly number[], inner: string): string => `<g class="oak-node" data-path="${path}" data-x="${x}" data-y="${y}" data-w="${w}" data-h="${h}">${inner}</g>`;

/** One unit is one pixel; the box of a text starts at its place. */
function sheet(kind: string, body: string): SVGSVGElement {
  document.body.innerHTML = `<svg data-oak="${kind}">${body}</svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('no svg');
  const matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  Object.assign(svg, {
    getScreenCTM: () => ({ ...matrix, inverse: () => matrix }),
    createSVGPoint: () => ({ x: 0, y: 0, matrixTransform(this: { x: number; y: number }) { return { x: this.x, y: this.y }; } }),
  });
  for (const t of svg.querySelectorAll('text')) Object.assign(t, { getBBox: () => ({ x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')), width: 40, height: 12 }) });
  return svg;
}

function open(svg: SVGSVGElement, query: string, x = 0, y = 0) {
  const target = svg.querySelector(query);
  expect(labelDoubleClick(svg, { target, clientX: x, clientY: y })).toBe(true);
  const { edit } = useLabelEdit.getState();
  if (!edit) throw new Error('no editor');
  return edit;
}

describe('double click on the texts of a sequence', () => {
  const SEQ: JsonObject = {
    type: 'sequence',
    participants: [{ id: 'a', label: 'Ana' }, { id: 'b' }],
    steps: [{ from: 'a', to: 'b', label: 'comprar' }, { note: 'revisa', over: ['a'] }, { block: 'opt', label: 'sin saldo', steps: [{ from: 'b', to: 'a' }], else: [] }],
  };
  const draw = (): SVGSVGElement =>
    sheet(
      'sequence',
      node('steps.2', [0, 100, 300, 80], '<path/>') +
        node('participants.0', [0, 0, 80, 40], '<text x="20" y="10">Ana</text>') +
        node('steps.0', [40, 50, 200, 26], '<text x="120" y="52" text-anchor="middle">comprar</text>') +
        node('steps.1', [40, 80, 80, 20], '<text x="50" y="84">revisa</text>') +
        node('steps.2', [0, 100, 300, 80], '<text x="8" y="104">opt</text><text x="60" y="104">[sin saldo]</text>'),
    );

  it.each([
    ['steps.0', 'comprar', 'label'],
    ['steps.1', 'revisa', 'note'],
    ['steps.2', 'sin saldo', 'label'],
    ['participants.0', 'Ana', 'label'],
  ])('%s opens with «%s» and writes it', (path, text, key) => {
    openPartDoc(SEQ, 'sequence', []);
    const edit = open(draw(), `g[data-path="${path}"]:has(text) text`);
    expect(edit.text).toBe(text);
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: [path] });
    finishLabel(edit, 'otro');
    expect(objectAt(docNow(), path)?.[key]).toBe('otro');
  });

  it('the editor is over the text, not over the whole line or the whole block', () => {
    openPartDoc(SEQ, 'sequence', []);
    const message = open(draw(), 'g[data-path="steps.0"] text').box;
    expect(message.x + message.w / 2).toBe(140);
    expect(message.y + message.h / 2).toBe(58);
    expect(open(draw(), 'g[data-path="steps.2"]:has(text) text').box).toMatchObject({ x: 56 });
  });
});

describe('double click on the texts of a Gantt', () => {
  it('the name in the table and the bar both open the name of the task', () => {
    openPartDoc({ type: 'gantt', sections: [{ title: 'Uno', tasks: [{ id: 'a', name: 'Motor', start: '2026-12-07', duration: '1w' }] }] }, 'gantt', []);
    const svg = sheet('gantt', `<path class="g-grid-major" d="M100 0L100 126"/>${node('sections.0', [10, 0, 390, 24], '<rect/>')}<text class="t-lbl" x="12" y="31">Motor</text>${node('sections.0.tasks.0', [100, 30, 70, 14], '<rect/>')}`);
    const edit = open(svg, '.t-lbl', 20, 37);
    expect(edit).toMatchObject({ text: 'Motor', target: { kind: 'part', path: 'sections.0.tasks.0' }, box: { x: 8 } });
    expect(open(svg, 'g[data-path="sections.0.tasks.0"] rect', 120, 37).target).toEqual(edit.target);
    finishLabel(useLabelEdit.getState().edit ?? edit, 'Editor');
    expect(objectAt(docNow(), 'sections.0.tasks.0')?.name).toBe('Editor');
  });
});

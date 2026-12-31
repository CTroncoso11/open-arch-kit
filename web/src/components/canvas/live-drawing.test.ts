// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { openPartDoc } from '../inspector/parts/test-utils';
import { LiveDrawing, matchDrawing } from './live-drawing';

const { preview } = vi.hoisted(() => ({ preview: vi.fn() }));
vi.mock('../../drawing/index', () => ({ drawing: { preview, convert: vi.fn(), sheet: vi.fn(), start: vi.fn() }, afterFirstPaint: vi.fn() }));

setupDom();

const sheet = (w: number, lines: readonly string[] = ['Uno']): string =>
  `<svg data-oak="flow" viewBox="0 0 ${w} 90"><g class="oak-page-back"><rect width="${w}"/></g>` +
  `<g class="oak-edge" data-index="0"><path d="M${w} 20H400"/></g>` +
  `<g class="oak-node" data-id="a" data-w="${w}"><rect width="${w}"/>${lines.map((l) => `<text>${l}</text>`).join('')}</g></svg>`;

function onScreen(html: string): SVGSVGElement {
  document.body.innerHTML = html;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('no svg');
  return svg;
}

const widthOf = (svg: Element): string | null | undefined => svg.querySelector('.oak-node rect')?.getAttribute('width');

beforeEach(() => {
  preview.mockReset();
  openPartDoc({ type: 'flow', nodes: [{ id: 'a', label: 'Uno' }], edges: [] }, 'flow');
});

describe('the drawing that follows a drag', () => {
  it('changes the pieces in place, with their lines, and leaves the page and the marks of the canvas', () => {
    const svg = onScreen(sheet(100));
    const node = svg.querySelector('.oak-node');
    const rect = node?.querySelector('rect');
    node?.classList.add('dim');
    const next = new DOMParser().parseFromString(sheet(160, ['Uno', 'Dos']), 'text/html').querySelector('svg');
    if (next) matchDrawing(svg, next);
    expect(svg.querySelector('.oak-node')).toBe(node);
    expect(node?.getAttribute('data-w')).toBe('160');
    expect(node?.classList.contains('dim')).toBe(true);
    expect(node?.querySelectorAll('text')).toHaveLength(2);
    expect(svg.querySelector('.oak-edge path')?.getAttribute('d')).toBe('M160 20H400');
    expect(svg.getAttribute('viewBox')).toBe('0 0 100 90');
    expect(svg.querySelector('.oak-page-back rect')?.getAttribute('width')).toBe('100');
    expect(rect?.isConnected).toBe(false);
  });

  it('keeps each piece when they change places, as the branches of a mind map do', () => {
    const idea = (path: string, w: number): string => `<g class="oak-node" data-path="${path}" data-w="${w}"><rect width="${w}"/></g>`;
    const svg = onScreen(`<svg data-oak="mindmap"><style></style>${idea('0', 10)}${idea('1', 20)}<g class="oak-ov"></g></svg>`);
    const [first, second] = svg.querySelectorAll('.oak-node');
    const next = new DOMParser().parseFromString(`<svg data-oak="mindmap"><style></style>${idea('1', 25)}${idea('2', 30)}${idea('0', 15)}</svg>`, 'text/html').querySelector('svg');
    if (next) matchDrawing(svg, next);
    const now = [...svg.querySelectorAll('.oak-node')];
    expect(now.map((el) => el.getAttribute('data-w'))).toEqual(['25', '30', '15']);
    expect([now[2], now[0]]).toEqual([first, second]);
    expect(svg.lastElementChild?.getAttribute('class')).toBe('oak-ov');
  });

  it('skips what the hand has left behind, and comes back on cancel', async () => {
    const svg = onScreen(sheet(100));
    preview.mockImplementation((_file: string, text: string) => Promise.resolve({ html: sheet(Number(text)) }));
    const drawn = vi.fn();
    const live = new LiveDrawing(svg, drawn, vi.fn());
    for (const w of ['110', '120', '130']) live.show(() => w);
    await vi.waitFor(() => expect(widthOf(svg)).toBe('130'));
    // The panel also asks for the drawing of the open document.
    expect(preview.mock.calls.map(([, text]) => text).filter((text) => /^\d+$/.test(text))).toEqual(['110', '130']);
    expect(drawn).toHaveBeenCalledTimes(2);
    // With the turn of the document, one would take the place of the other.
    expect(preview.mock.calls.filter(([, text]) => /^\d+$/.test(text)).map((call) => call[4])).toEqual(['live', 'live']);
    live.restore();
    expect(widthOf(svg)).toBe('100');
  });

  it('puts nothing on screen once it is over, and says when it cannot draw', async () => {
    const svg = onScreen(sheet(100));
    const lost = vi.fn();
    preview.mockRejectedValue(new Error('no worker'));
    new LiveDrawing(svg, vi.fn(), lost).show(() => '110');
    await vi.waitFor(() => expect(lost).toHaveBeenCalledOnce());
    let arrive: (out: { html: string }) => void = () => undefined;
    preview.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    const drawn = vi.fn();
    const live = new LiveDrawing(svg, drawn, lost);
    live.show(() => '120');
    live.stop();
    arrive({ html: sheet(120) });
    await Promise.resolve();
    await Promise.resolve();
    expect(widthOf(svg)).toBe('100');
    expect(drawn).not.toHaveBeenCalled();
    expect(lost).toHaveBeenCalledOnce();
  });
});

// @vitest-environment jsdom
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { langFrom } from 'oak-format/engine/i18n/lang.js';
import type { Job, JobResult } from '../../drawing/protocol';
import type { ExportBackground, ExportTheme } from '../../api/schemas';

type SheetRequest = Omit<Extract<Job, { kind: 'sheet' }>, 'kind' | 'fileRefs'>;
type SheetResult = Extract<JobResult, { kind: 'sheet' }>;

const sheetMock = vi.hoisted(() => vi.fn<(request: SheetRequest, signal?: AbortSignal) => Promise<SheetResult>>());

vi.mock('../../drawing/index', () => ({ drawing: { sheet: sheetMock, preview: vi.fn(), convert: vi.fn(), start: vi.fn() } }));

import { runJob } from '../../drawing/run-job';

const FLOW = {
  type: 'flow',
  title: 'Pedido',
  nodes: [
    { id: 'a', label: 'Recibir' },
    { id: 'b', label: 'Validar' },
  ],
  edges: [{ from: 'a', to: 'b' }],
};
const FLOW_TEXT = JSON.stringify(FLOW);
const THEMES: readonly ExportTheme[] = ['light', 'dark', 'print'];
const BACKGROUNDS: readonly ExportBackground[] = ['solid', 'transparent'];

/** SHA-256 of Node's sheet export for FLOW, one per format, theme and background. */
const SNAPSHOTS: Readonly<Record<string, string>> = {
  'svg/light/solid': '5174e213f4a252844ab6bb15c4930af8ef3b1a3b162afb71e36c7cd117bd6c2d',
  'svg/light/transparent': 'ec5a11e11e032ec168fc35d8f0fe6593a21384719844e434e9dc4811b29acd62',
  'svg/dark/solid': 'f0a03bf0ceb55e07eda9e1cc0436437e5c4f1dd2470aef1ac14100152bd80242',
  'svg/dark/transparent': '608045360cab54024b3d8d2af6e171d3cc1d9e515a473cf1365f25968f4f5e08',
  'svg/print/solid': 'd6c24f334e484e750880b50d105741e4035543066ab21380b5e587c573601e74',
  'svg/print/transparent': '6a7556519751de05e29a9db7920aa760228dec4fb507b92b544010cfe92151b5',
  'svg-animated/light/solid': '4cea7194b6451ec941217d03242278580cab07fd83dd8a2e703e3ec904832116',
  'svg-animated/light/transparent': '0e1e7be9fa20e30002ca1db44a0f468e040d479987e83fdbd906013d18118dd9',
  'svg-animated/dark/solid': 'ca28c8f06003778dc2d6529e568d7cd7fef26cd14147b3e56fe60a0f625167b1',
  'svg-animated/dark/transparent': '53f28c008d7343e12d8bc21e6852855e45fd51617fd3cd198a4f4a21f200974a',
  'svg-animated/print/solid': '6da68b29ba174909b195c6a1bb15c30e28e5a81ed20efdbb70e643ca6acae248',
  'svg-animated/print/transparent': '6bb4752ab0a4405231bbb4d003dd9a4b66fb0d0a0af8651390bf1b45a41b4377',
};

beforeEach(() => {
  langFrom(() => 'es');
  sheetMock.mockReset();
  sheetMock.mockImplementation(async (request) => {
    const outcome = await runJob({
      kind: 'sheet',
      file: request.file,
      text: request.text,
      ...(request.page === undefined ? {} : { page: request.page }),
      fileRefs: 'refuse',
      format: request.format,
      options: request.options,
    });
    if (outcome.type !== 'done' || outcome.result.kind !== 'sheet') throw new Error('sheet job failed');
    return outcome.result;
  });
});

describe('SVG exports', () => {
  it.each(['svg', 'svg-animated'] as const)('%s equals the Node snapshot of the drawing worker for every theme and background', async (format) => {
    const { exportLocally } = await import('./index');
    for (const theme of THEMES) {
      for (const background of BACKGROUNDS) {
        const out = await exportLocally({ file: 'plano.json', text: FLOW_TEXT, format, options: { theme, background } });
        expect(out.blob.type).toBe('image/svg+xml');
        const bytes = new TextDecoder().decode(await out.blob.arrayBuffer());
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(SNAPSHOTS[`${format}/${theme}/${background}`]);
        expect(sheetMock).toHaveBeenLastCalledWith(
          { file: 'plano.json', text: FLOW_TEXT, format, options: { theme, background } },
          undefined,
        );
      }
    }
  });

  it('passes the motion preset and page to the drawing worker for animated SVG', async () => {
    const { exportLocally } = await import('./index');
    const controller = new AbortController();
    sheetMock.mockResolvedValueOnce({ kind: 'sheet', html: '', svg: '<svg/>', name: 'paginas-dos', loopMs: 0 });

    await exportLocally({
      file: 'paginas.json',
      text: '{}',
      page: 'dos',
      format: 'svg-animated',
      options: { theme: 'dark', background: 'solid', motion: 'walkthrough' },
      signal: controller.signal,
    });

    expect(sheetMock).toHaveBeenLastCalledWith(
      {
        file: 'paginas.json',
        text: '{}',
        page: 'dos',
        format: 'svg-animated',
        options: { theme: 'dark', background: 'solid', motion: 'walkthrough' },
      },
      controller.signal,
    );
  });
});

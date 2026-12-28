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
  'svg/light/solid': 'c9c4eb6cd7c2a890aea6fcf6187741e7391fc5af53a45472e731b9e6b0766cde',
  'svg/light/transparent': '5f97b9165bfbe8b1a447dee76fb6803f948b967a84d9b00810835b7e11176623',
  'svg/dark/solid': '04343c048e5eeacf8e1d641caac6d92aa36f1beacb1f7dc47d251f97a34c4171',
  'svg/dark/transparent': 'cbb518af8f4c8ee709ea929068abdfad1317d12b8b44af841f6baf2d4fe85a47',
  'svg/print/solid': '9deb00b4da9b1681cc2aa215485b258330accaff487034a44bdd6d5ad5a37eb9',
  'svg/print/transparent': 'd573cdc5ec2bc3bd5b446a73f439c0d270f79ba3ba00068839123f173b31adde',
  'svg-animated/light/solid': '5d8a17b800bb0d224739d8fae1362acea63823fe43ecd016630a3af951858a97',
  'svg-animated/light/transparent': '25d5d13548cc29ce9f5659790e8d7cd12a6327e31693ea4e6508f9886b567b2e',
  'svg-animated/dark/solid': '3a16e34f26a3289b47c0393f77e682bada9a675446471de234809b3833a0cdc0',
  'svg-animated/dark/transparent': 'fab7aa19956ffc469588d93d738e0c4ca74fe50b4a13c00e70fb43e3681fa44a',
  'svg-animated/print/solid': '42dc3224418b3fb4e522f8650d3a6faa677c5031ec1afb644da97ccbd8f470a8',
  'svg-animated/print/transparent': '7951637c4200e7decaaa166f30a3ac383b769fed43adb06af41113d0c9f87795',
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

// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  IconBodiesFile,
  IconIndexFile,
  IconIndexRow,
  IconLibId,
  IconLibMeta,
  IconManifest,
} from '../../../../src/model/index.ts';
import type { WebIconSource } from '../../icons/source';
import { useIcons } from '../../store/icons';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { openPartDoc } from '../inspector/parts/test-utils';
import { Palette } from './Palette';

setupDom();

const FLOW = { type: 'flow', nodes: [], edges: [] };

function rowsOf(lib: IconLibId, count: number): IconIndexRow[] {
  return Array.from({ length: count }, (_, i) => [
    `icon-${i}`,
    lib === 'aws4' && i === 5 ? 'Lambda' : `Icon ${i}`,
    i % 2,
    Math.floor(i / 120),
    'alpha beta',
  ] as const);
}

const licence = {
  holder: 'Amazon Web Services, Inc.',
  terms: 'para diagramas',
  url: 'https://example.test/icons',
  source: 'test',
  sourceLicence: 'test',
  trademark: 'marca',
};

function meta(id: IconLibId, label: string, count: number, status: IconLibMeta['status']): IconLibMeta {
  return {
    id,
    label,
    status,
    count,
    shards: Math.ceil(count / 120),
    categories: ['Compute', 'Storage'],
    version: `${id}-v1`,
    skipped: 0,
    licence,
    ...(status === 'blocked' ? { reason: 'No se puede redistribuir.', substitutes: ['si:jira'] } : {}),
  };
}

interface Fake {
  source: WebIconSource;
  manifest: ReturnType<typeof vi.fn>;
  index: ReturnType<typeof vi.fn>;
  shard: ReturnType<typeof vi.fn>;
}

function makeFake(): Fake {
  const aws = meta('aws4', 'AWS', 1012, 'ready');
  const gcp = meta('gcp', 'Google Cloud', 988, 'ready');
  const atlassian = meta('atlassian', 'Atlassian', 0, 'blocked');
  const manifest: IconManifest = { libs: [aws, gcp, atlassian] };
  const rows: Record<string, IconIndexRow[]> = { aws4: rowsOf('aws4', 1012), gcp: rowsOf('gcp', 988) };
  const manifestFn = vi.fn(async () => manifest);
  const indexFn = vi.fn(async (m: IconLibMeta): Promise<IconIndexFile> => ({
    lib: m.id,
    version: m.version,
    rows: rows[m.id] ?? [],
  }));
  const shardFn = vi.fn(async (m: IconLibMeta, n: number): Promise<IconBodiesFile> => {
    const icons: Record<string, { vb: string; body: string }> = {};
    for (const row of rows[m.id] ?? []) if (row[3] === n) icons[row[0]] = { vb: '0 0 24 24', body: `<path d="M${n} 0h1v1z"/>` };
    return { lib: m.id, shard: n, icons };
  });
  return { source: { manifest: manifestFn, index: indexFn, shard: shardFn }, manifest: manifestFn, index: indexFn, shard: shardFn };
}

let fake: Fake;

beforeEach(() => {
  fake = makeFake();
  useIcons.getState().setIconSource(fake.source);
  openPartDoc(FLOW, 'flow');
});

describe('Palette · íconos', () => {
  it("busca íconos con dos o más letras y muestra la sección Íconos con la coincidencia", async () => {
    render(<Palette />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar en la paleta' }), 'lam');
    const region = await screen.findByRole('region', { name: 'Íconos' });
    const tile = await within(region).findByRole('button', { name: 'Lambda' });
    expect(tile.title).toBe('Lambda · AWS / Storage');
    expect(fake.index).toHaveBeenCalledTimes(2);
    expect(fake.index.mock.calls.map((call) => (call[0] as IconLibMeta).id).sort()).toEqual(['aws4', 'gcp']);
    expect(fake.manifest).toHaveBeenCalledTimes(1);
  });

  it('muestra la fila de íconos recientes sin consultar', async () => {
    useUi.setState({ recentIcons: ['aws4:icon-5'] });
    render(<Palette />);
    const region = await screen.findByRole('region', { name: 'Íconos recientes' });
    await within(region).findByRole('button', { name: 'Lambda' });
  });

  it('expande una biblioteca habilitada y carga su índice y categorías al abrirla', async () => {
    useUi.setState({ paletteIconLibs: ['aws4'] });
    render(<Palette />);
    const toggle = await screen.findByRole('button', { name: 'AWS · 1012' });
    expect(fake.index).not.toHaveBeenCalled();
    await userEvent.click(toggle);
    await waitFor(() => expect(fake.index).toHaveBeenCalledTimes(1));
    expect((fake.index.mock.calls[0]?.[0] as IconLibMeta).id).toBe('aws4');
    const region = screen.getByRole('region', { name: 'AWS · 1012' });
    expect(within(region).getByRole('combobox', { name: 'Categoría de AWS' })).toBeTruthy();
    expect(within(region).getByRole('option', { name: 'Todas las categorías' })).toBeTruthy();
    await within(region).findByRole('button', { name: 'Lambda' });
    await userEvent.selectOptions(within(region).getByRole('combobox', { name: 'Categoría de AWS' }), 'Compute');
    expect(within(region).queryByRole('button', { name: 'Lambda' })).toBeNull();
    expect(within(region).getByRole('button', { name: 'Icon 0' })).toBeTruthy();
  });

  it('no consulta bibliotecas bloqueadas aunque estén guardadas', async () => {
    useUi.setState({ paletteIconLibs: ['atlassian'] });
    render(<Palette />);
    await waitFor(() => expect(fake.manifest).toHaveBeenCalledTimes(1));
    expect(fake.index).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: /Atlassian/ })).toBeNull();
  });
});

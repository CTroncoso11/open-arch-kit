// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import { panelDataUrl, resetPanelDataCache } from '../../api/client';
import type { PackageSummary, PackageVersion } from '../../api/packages';
import { useCloud } from '../cloud/state';
import { useMode } from '../../sync/mode';
import { json, notFound, setupDom, stubFetch } from '../../test/setup-dom';
import { CloudApp } from '../cloud/CloudApp';
import { writePack } from 'oak-format/engine/model/four/pack.js';
import { resetPackageCopyCache } from './preview-cache';

const session = vi.hoisted(() => ({
  openCloudDoc: vi.fn(async (): Promise<void> => undefined),
  closeCloudDoc: vi.fn(),
  readLocalCopy: vi.fn(async (): Promise<undefined> => undefined),
  connectAhead: vi.fn(),
  AHEAD_MS: 15_000,
}));
vi.mock('../../sync/session', () => session);
const preview = vi.hoisted(() => vi.fn(async (_copy: PackageCopy, _name: string, _animated: boolean): Promise<string> => '<svg data-oak="flow"></svg>'));
vi.mock('./preview-render', () => ({ renderPackagePreview: preview }));

const leaveForGood = vi.hoisted(() => vi.fn<(url: string) => void>());
vi.mock('../cloud/route', async (original) => ({ ...(await original<typeof import('../cloud/route')>()), leaveForGood }));

setupDom();

const copy: PackageCopy = { version: 2, order: 1, title: 'Brand', author: 'Oak', license: 'CC0-1.0', styles: { '.brand': { order: 1, fill: '#c33c00' } } };
const summary = (version = 2): PackageSummary => ({
  owner: 'oak',
  name: 'brand',
  title: 'Brand',
  description: 'Un look',
  author: 'Oak',
  license: 'CC0-1.0',
  level: 'public',
  kinds: ['styles'],
  version,
  likes: 1,
  uses: 1,
  liked: false,
  favourite: false,
  mine: false,
  official: true,
  available: true,
  updatedAt: '2026-12-28T10:00:00Z',
});
const versionOf = (version: number, latest = 2): PackageVersion => ({
  package: summary(version),
  version,
  latest,
  text: writePack({ name: 'oak/brand', copy: { ...copy, version } }),
  notes: '',
  createdAt: '2026-12-28T10:00:00Z',
  basedOn: null,
  hidden: null,
});

beforeEach(() => {
  resetPanelDataCache();
  resetPackageCopyCache();
  preview.mockClear();
  useMode.setState({ mode: 'cloud', google: true, guestDays: 7 });
  useCloud.setState({ user: undefined, docs: [], listed: false, listError: '', current: undefined, teams: [], space: null });
});

const WORKBENCH = <p>lienzo</p>;

describe('public community routes in CloudApp', () => {
  it('opens explore without signing in', async () => {
    history.replaceState(null, '', '/#/p');
    stubFetch(({ url }) => {
      if (url === '/api/cloud/me') return json({ message: 'Sin sesión' }, 401);
      if (url.startsWith('/api/cloud/packages?')) return json({ items: [], cursor: null });
      if (url === panelDataUrl('vocab/es.json')) return json({ tech: [], icons: [], enums: {} });
      return notFound();
    });
    render(<CloudApp workbench={WORKBENCH} />);
    expect(await screen.findByRole('heading', { name: 'Paquetes de la comunidad' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Continuar como invitado' })).toBeNull();
  });

  it('opens a package and an exact version without signing in', async () => {
    history.replaceState(null, '', '/#/p/oak/brand/1');
    stubFetch(({ url, method }) => {
      if (url === '/api/cloud/me') return json({ message: 'Sin sesión' }, 401);
      if (url === '/api/cloud/packages/oak/brand/versions/1' && method === 'GET') return json(versionOf(1));
      if (url === '/api/cloud/packages/oak/brand/versions' && method === 'GET') return json([{ version: 2, notes: '', createdAt: '2026-12-28T10:00:00Z' }]);
      if (url === panelDataUrl('vocab/es.json')) return json({ tech: [], icons: [], enums: {} });
      return notFound();
    });
    render(<CloudApp workbench={WORKBENCH} />);
    expect(await screen.findByRole('heading', { name: 'Brand' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Hay una versión más nueva: la 2.');
    expect(screen.queryByRole('button', { name: 'Continuar como invitado' })).toBeNull();
  });

  it.each([
    ['#/legal/terms', 'https://openarchkit.dev/es/terms/'],
    ['#/legal/privacy', 'https://openarchkit.dev/es/privacy/'],
  ])('takes %s to the site without signing in', async (hash, url) => {
    history.replaceState(null, '', `/${hash}`);
    stubFetch(({ url }) => {
      if (url === '/api/cloud/me') return json({ message: 'Sin sesión' }, 401);
      if (url === panelDataUrl('vocab/es.json')) return json({ tech: [], icons: [], enums: {} });
      return notFound();
    });
    render(<CloudApp workbench={WORKBENCH} />);
    await waitFor(() => expect(leaveForGood).toHaveBeenCalledWith(url));
    expect(screen.queryByRole('button', { name: 'Continuar como invitado' })).toBeNull();
  });
});

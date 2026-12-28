// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FAMILY_DEFAULTS,
  FAMILY_LABEL,
  FAMILY_ORDER,
  catalogSections,
  type IconBodiesFile,
  type IconIndexFile,
  type IconLibMeta,
  type IconManifest,
  type PaletteItem,
  type ShapeFamily,
} from '../../../../src/model/index.ts';
import type { WebIconSource } from '../../icons/source';
import { useIcons } from '../../store/icons';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { MoreShapesDialog } from './MoreShapesDialog';

const added = vi.hoisted(() => [] as PaletteItem[]);

vi.mock('../canvas/actions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../canvas/actions')>();
  return {
    ...actual,
    addAtCenter: (item: PaletteItem) => {
      added.push(item);
    },
  };
});

setupDom();

const licence = (holder: string) => ({
  holder,
  terms: 'para diagramas',
  url: 'https://example.test/icons',
  source: 'test',
  sourceLicence: 'test',
  trademark: 'marca',
});

const awsMeta: IconLibMeta = {
  id: 'aws4',
  label: 'AWS',
  status: 'ready',
  count: 12,
  shards: 1,
  categories: ['Compute'],
  version: 'aws-v1',
  skipped: 0,
  licence: licence('Amazon Web Services, Inc.'),
};
const gcpMeta: IconLibMeta = {
  id: 'gcp',
  label: 'Google Cloud',
  status: 'ready',
  count: 6,
  shards: 1,
  categories: ['Data'],
  version: 'gcp-v1',
  skipped: 0,
  licence: licence('Google LLC'),
};
const blockedMeta: IconLibMeta = {
  id: 'atlassian',
  label: 'Atlassian',
  status: 'blocked',
  reason: 'Atlassian solo permite usar sus íconos en productos de Atlassian.',
  substitutes: ['si:jira', 'si:confluence'],
  count: 0,
  shards: 0,
  categories: [],
  version: 'atl-v1',
  skipped: 0,
  licence: licence('Atlassian Pty Ltd'),
};

function makeFake() {
  const manifest: IconManifest = { libs: [awsMeta, gcpMeta, blockedMeta] };
  const rows = {
    aws4: Array.from({ length: 12 }, (_, i) => [`icon-${i}`, `AWS ${i}`, 0, 0, 'aws'] as const),
    gcp: Array.from({ length: 6 }, (_, i) => [`icon-${i}`, `GCP ${i}`, 0, 0, 'gcp'] as const),
  };
  const manifestFn = vi.fn(async () => manifest);
  const indexFn = vi.fn(async (meta: IconLibMeta): Promise<IconIndexFile> => ({
    lib: meta.id,
    version: meta.version,
    rows: rows[meta.id as keyof typeof rows] ?? [],
  }));
  const shardFn = vi.fn(async (meta: IconLibMeta, n: number): Promise<IconBodiesFile> => {
    const icons: Record<string, { vb: string; body: string }> = {};
    for (const row of rows[meta.id as keyof typeof rows] ?? []) {
      if (row[3] === n) icons[row[0]] = { vb: '0 0 24 24', body: '<path d="M0 0h1v1z"/>' };
    }
    return { lib: meta.id, shard: n, icons };
  });
  const source: WebIconSource = { manifest: manifestFn, index: indexFn, shard: shardFn };
  return { source, manifest: manifestFn, index: indexFn, shard: shardFn };
}

let fake: ReturnType<typeof makeFake>;

beforeEach(() => {
  added.length = 0;
  fake = makeFake();
  useIcons.getState().setIconSource(fake.source);
});

const checkboxFor = (dialog: HTMLElement, family: ShapeFamily): HTMLInputElement => {
  const label = FAMILY_LABEL[family];
  const found = within(dialog)
    .getAllByRole('checkbox')
    .find((el) => el.closest('label')?.textContent?.trim().startsWith(`${label} (`));
  if (!found) throw new Error(`Falta la familia ${family}`);
  return found as HTMLInputElement;
};

describe('MoreShapesDialog', () => {
  it('ordena las familias según FAMILY_ORDER', () => {
    render(<MoreShapesDialog kind="flow" open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Más formas' });
    const sections = catalogSections('flow');
    const expected = FAMILY_ORDER.flatMap((family) => {
      const section = sections.find((s) => s.family === family);
      return section ? [`${FAMILY_LABEL[family]} (${section.count})`] : [];
    });
    const rendered = within(dialog)
      .getAllByRole('checkbox')
      .map((el) => el.closest('label')?.textContent?.trim());
    expect(rendered).toEqual(expected);
    const positions = rendered.map((text) => FAMILY_ORDER.findIndex((family) => text?.startsWith(`${FAMILY_LABEL[family]} (`)));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('aplica la selección en orden de FAMILY_ORDER y cierra', async () => {
    useUi.getState().setPaletteFamilies('flow', ['bpmn', 'flowchart']);
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<MoreShapesDialog kind="flow" open onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Más formas' });
    expect(checkboxFor(dialog, 'flowchart').checked).toBe(true);
    expect(checkboxFor(dialog, 'bpmn').checked).toBe(true);
    expect(checkboxFor(dialog, 'basic').checked).toBe(false);

    await user.click(checkboxFor(dialog, 'general'));
    await user.click(within(dialog).getByRole('button', { name: 'Aplicar' }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useUi.getState().paletteFamilies.flow).toEqual(FAMILY_ORDER.filter((family) => ['bpmn', 'flowchart', 'general'].includes(family)));
  });

  it('Restablecer vuelve a FAMILY_DEFAULTS y Aplicar los guarda en orden', async () => {
    useUi.getState().setPaletteFamilies('flow', ['bpmn']);
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<MoreShapesDialog kind="flow" open onClose={onClose} />);
    const dialog = screen.getByRole('dialog', { name: 'Más formas' });
    expect(checkboxFor(dialog, 'bpmn').checked).toBe(true);
    expect(checkboxFor(dialog, 'basic').checked).toBe(false);

    await user.click(checkboxFor(dialog, 'basic'));
    await user.click(checkboxFor(dialog, 'bpmn'));
    await user.click(within(dialog).getByRole('button', { name: 'Restablecer' }));

    const offered = new Set(catalogSections('flow').map((section) => section.family));
    for (const family of FAMILY_DEFAULTS.flow.filter((family) => offered.has(family))) {
      expect(checkboxFor(dialog, family).checked, family).toBe(true);
    }
    expect(checkboxFor(dialog, 'bpmn').checked).toBe(false);
    expect(checkboxFor(dialog, 'dfd').checked).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Aplicar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(useUi.getState().paletteFamilies.flow).toEqual(FAMILY_ORDER.filter((family) => FAMILY_DEFAULTS.flow.includes(family)));
  });

  it('cambia entre las pestañas Formas e Íconos', async () => {
    const user = userEvent.setup();
    render(<MoreShapesDialog kind="flow" open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Más formas' });
    expect(within(dialog).getByRole('tab', { name: 'Formas' }).getAttribute('aria-selected')).toBe('true');
    expect(within(dialog).getByLabelText('Esenciales (2)')).toBeTruthy();
    await user.click(within(dialog).getByRole('tab', { name: 'Íconos' }));
    expect(within(dialog).getByRole('tab', { name: 'Íconos' }).getAttribute('aria-selected')).toBe('true');
    expect(within(dialog).queryByLabelText('Esenciales (2)')).toBeNull();
    expect(within(dialog).getByRole('searchbox', { name: 'Filtrar bibliotecas' })).toBeTruthy();
  });

  it('carga el índice y las primeras miniaturas solo al abrir la pestaña Íconos y aplica las bibliotecas', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<MoreShapesDialog kind="flow" open onClose={onClose} />);
    expect(fake.manifest).not.toHaveBeenCalled();
    expect(fake.index).not.toHaveBeenCalled();
    expect(fake.shard).not.toHaveBeenCalled();

    const dialog = screen.getByRole('dialog', { name: 'Más formas' });
    await user.click(within(dialog).getByRole('tab', { name: 'Íconos' }));
    await waitFor(() => expect(fake.index).toHaveBeenCalledTimes(2));
    expect(fake.index.mock.calls.map((call) => (call[0] as IconLibMeta).id).sort()).toEqual(['aws4', 'gcp']);
    await waitFor(() => expect(fake.shard).toHaveBeenCalled());
    for (const call of fake.shard.mock.calls) expect((call[0] as IconLibMeta).status).toBe('ready');
    expect(fake.index.mock.calls.some((call) => (call[0] as IconLibMeta).id === 'atlassian')).toBe(false);

    const aws = within(dialog).getByRole('checkbox', { name: 'AWS' });
    await user.click(aws);
    await user.click(within(dialog).getByRole('button', { name: 'Aplicar' }));
    expect(useUi.getState().paletteIconLibs).toEqual(['aws4']);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(within(dialog).getAllByText('Términos')[0]?.getAttribute('href')).toBe('https://example.test/icons');
  });

  it('muestra la fila bloqueada deshabilitada, con su motivo y chips sustitutos', async () => {
    const user = userEvent.setup();
    render(<MoreShapesDialog kind="flow" open onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Más formas' });
    await user.click(within(dialog).getByRole('tab', { name: 'Íconos' }));
    await waitFor(() => expect(fake.manifest).toHaveBeenCalled());
    const blocked = (await within(dialog).findByRole('checkbox', { name: 'Atlassian' })) as HTMLInputElement;
    expect(blocked.disabled).toBe(true);
    expect(within(dialog).getByText(/^Atlassian solo permite usar sus íconos y logos/)).toBeTruthy();
    const chip = within(dialog).getByRole('button', { name: 'Jira' });
    expect(chip.title).toBe('si:jira');
    await user.click(chip);
    expect(added).toEqual([{ type: 'icon', ref: 'si:jira', title: 'Jira' }]);
  });
});

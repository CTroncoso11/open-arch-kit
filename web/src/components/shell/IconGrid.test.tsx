// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PALETTE_MIME, type PaletteItem } from '../../../../src/model/index.ts';
import { setupDom } from '../../test/setup-dom';
import { IconGrid, type IconGridItem } from './IconGrid';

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

import { useIcons } from '../../store/icons';

setupDom();

const ICONS: IconGridItem[] = Array.from({ length: 2000 }, (_, i) => ({
  name: `aws4:icon-${i}`,
  title: `Icon ${i}`,
  tooltip: `Icon ${i} · AWS / Compute`,
  libLabel: 'AWS',
}));

beforeEach(() => {
  added.length = 0;
  useIcons.getState().setIconSource({
    manifest: async () => ({ libs: [] }),
    index: async () => ({ lib: 'aws4', version: 'v', rows: [] }),
    shard: async () => ({ lib: 'aws4', shard: 0, icons: {} }),
  });
});

describe('IconGrid', () => {
  it('window-renders only the visible rows instead of all items', () => {
    render(<IconGrid items={ICONS} />);
    const tiles = screen.getAllByRole('button');
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.length).toBeLessThan(80);
    expect(screen.getByRole('button', { name: 'Icon 0' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Icon 1999' })).toBeNull();
  });

  it('moves the roving focus with arrows, Home, End and PageDown', () => {
    render(<IconGrid items={ICONS} />);
    const first = screen.getByRole('button', { name: 'Icon 0' });
    expect(first.tabIndex).toBe(0);
    first.focus();
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect((document.activeElement as HTMLElement).getAttribute('aria-label')).toBe('Icon 1');
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' });
    expect((document.activeElement as HTMLElement).getAttribute('aria-label')).toBe('Icon 5');
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' });
    expect((document.activeElement as HTMLElement).getAttribute('aria-label')).toBe('Icon 0');
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'PageDown' });
    expect((document.activeElement as HTMLElement).getAttribute('aria-label')).toBe('Icon 24');
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'End' });
    expect((document.activeElement as HTMLElement).getAttribute('aria-label')).toBe('Icon 1999');
  });

  it('drags an icon palette item with PALETTE_MIME', () => {
    render(<IconGrid items={ICONS} />);
    const tile = screen.getByRole('button', { name: 'Icon 0' });
    const setData = vi.fn();
    const setDragImage = vi.fn();
    fireEvent.dragStart(tile, { dataTransfer: { setData, setDragImage, effectAllowed: '' } });
    expect(setData).toHaveBeenCalledWith(PALETTE_MIME, JSON.stringify({ type: 'icon', ref: 'aws4:icon-0', title: 'Icon 0' }));
  });

  it('Enter adds the focused icon at the centre', () => {
    render(<IconGrid items={ICONS} />);
    const tile = screen.getByRole('button', { name: 'Icon 0' });
    fireEvent.keyDown(tile, { key: 'Enter' });
    expect(added).toEqual([{ type: 'icon', ref: 'aws4:icon-0', title: 'Icon 0' }]);
  });
});

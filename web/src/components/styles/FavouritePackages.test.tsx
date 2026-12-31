// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { packages, type PackageSummary } from '../../api/packages';
import { setupDom } from '../../test/setup-dom';
import { FavouritePackages } from './FavouritePackages';
import { bringPublished } from './use-package';

vi.mock('./use-package', () => ({ bringPublished: vi.fn<() => Promise<void>>() }));

setupDom();

type Page = Awaited<ReturnType<typeof packages.search>>;

const summary = (name: string): PackageSummary => ({
  owner: 'ana', name, title: `Pack ${name}`, description: '', author: 'ana', license: 'MIT', level: 'public', kinds: ['styles'],
  version: 1, likes: 0, uses: 0, liked: false, favourite: true, mine: false, official: false, available: true, updatedAt: '2026-12-28T10:00:00Z',
});

let answers: ((page: Page) => void)[];

beforeEach(() => {
  answers = [];
  vi.spyOn(packages, 'search').mockImplementation(() => new Promise<Page>((resolve) => answers.push(resolve)));
  vi.mocked(bringPublished).mockReset();
});

const answer = (turn: number, names: readonly string[], cursor: string | null): Promise<void> => act(async () => answers[turn]?.({ items: names.map(summary), cursor }));
const rows = (): string[] => within(screen.getByRole('list')).queryAllByRole('listitem').map((row) => row.textContent ?? '');

describe('the favourite packages', () => {
  it('an answer from before the list closed is not added to the new one', async () => {
    const user = userEvent.setup();
    render(<FavouritePackages />);
    const toggle = screen.getByRole('button', { name: 'Desde mis favoritos' });
    await user.click(toggle);
    await answer(0, ['one'], 'next');
    await user.click(screen.getByRole('button', { name: 'Ver más' }));
    await user.click(toggle);
    await user.click(toggle);
    await answer(2, ['one'], 'next');
    await answer(1, ['two'], null);
    expect(rows()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Ver más' })).toBeTruthy();
  });

  it('two quick clicks bring a package once', async () => {
    const user = userEvent.setup();
    let end = (): void => undefined;
    vi.mocked(bringPublished).mockImplementation(() => new Promise<void>((resolve) => { end = resolve; }));
    render(<FavouritePackages />);
    await user.click(screen.getByRole('button', { name: 'Desde mis favoritos' }));
    await answer(0, ['one'], null);
    const use = within(screen.getByRole('list')).getByRole<HTMLButtonElement>('button');
    await user.dblClick(use);
    expect(bringPublished).toHaveBeenCalledTimes(1);
    expect(use.disabled).toBe(true);
    await act(async () => end());
    expect(use.disabled).toBe(false);
  });
});

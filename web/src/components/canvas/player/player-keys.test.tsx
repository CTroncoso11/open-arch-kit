// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, expect, it } from 'vitest';
import { setupDom } from '../../../test/setup-dom';
import { usePlayerKeys } from './player-keys';
import { usePlayer } from './store';

setupDom();

function Page({ children }: { children: ReactNode }) {
  usePlayerKeys();
  return children;
}

const isPlaying = (): boolean => usePlayer.getState().preset !== undefined;

beforeEach(() => usePlayer.getState().play('walkthrough'));

it('Escape closes the player when a panel is open but the keyboard is somewhere else', () => {
  render(<Page><div role="dialog" data-panel="assist"><button type="button">dentro</button></div></Page>);
  screen.getByRole('button').focus();
  fireEvent.keyDown(screen.getByRole('button'), { key: 'Escape' });
  expect(isPlaying()).toBe(true);
  screen.getByRole('button').blur();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(isPlaying()).toBe(false);
});

it('Escape is first of an open menu, wherever the keyboard is', () => {
  render(<Page><div role="menu" /></Page>);
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(isPlaying()).toBe(true);
});

// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { setupDom } from '../../../test/setup-dom';
import { Playback } from './playback';
import { PlaybackControls } from './PlaybackControls';

setupDom();

const timeline = { steps: [], totalMs: 805, loop: false };

/* A browser rounds the value to the step, and with another one the end of a press on the slider goes back to the old time. */
it.each([
  [216.6, '220'],
  [799, '800'],
  [805, '800'],
])('writes %s ms on the slider as a time that it can say', (from, said) => {
  const playback = new Playback({ getAnimations: () => [{ currentTime: from, play: () => undefined, pause: () => undefined }] }, timeline);
  playback.pause();
  render(<PlaybackControls playback={playback} timeline={timeline} />);
  expect(screen.getByRole('slider').getAttribute('value')).toBe(said);
});

const still = (at: number, given: ConstructorParameters<typeof Playback>[1]): Playback => {
  const playback = new Playback({ getAnimations: () => [{ currentTime: at, play: () => undefined, pause: () => undefined }] }, given);
  playback.pause();
  return playback;
};

it('has a dot for each step, and says which one it is with its name and the time', () => {
  const steps = [{ startMs: 0, holdMs: 1000 }, { startMs: 1000, holdMs: 1000, label: 'propio' }, { startMs: 2000, holdMs: 2000 }];
  const given = { steps, totalMs: 4000, loop: true };
  const { container } = render(<PlaybackControls playback={still(1000, given)} timeline={given} labels={['Ana', 'Bea', 'Cid']} />);
  expect(screen.getByText('2 de 3: Bea')).toBeTruthy();
  expect(screen.getByText('1,0 de 4,0 s')).toBeTruthy();
  expect([...container.querySelectorAll<HTMLElement>('[data-step-dot]')].map((dot) => dot.style.left)).toEqual(['0%', '25%', '50%']);
  expect(container.querySelector<HTMLElement>('[data-passed]')?.style.width).toBe('25%');
});

it('leaves the first line for the name when there is little width', () => {
  const given = { steps: [{ startMs: 0, holdMs: 1000 }, { startMs: 1000, holdMs: 1000 }], totalMs: 2000, loop: true };
  render(<PlaybackControls playback={still(1000, given)} timeline={given} labels={['Ana', 'Bea']} rows={2} />);
  expect(screen.getByText('Bea')).toBeTruthy();
  expect(screen.getByText('2 de 2 · 1,0 s')).toBeTruthy();
});

it.each([1, 2] as const)('has its controls from the start, off while nothing is ready, in %s rows', (rows) => {
  render(<PlaybackControls playback={undefined} timeline={undefined} rows={rows} idle="Probar" busy />);
  expect(screen.getByRole('group').getAttribute('aria-busy')).toBe('true');
  expect(screen.getAllByRole('button').every((button) => button.matches(':disabled'))).toBe(true);
  expect(screen.getByRole('slider')).toHaveProperty('disabled', true);
  expect(screen.getByText('Probar')).toBeTruthy();
});

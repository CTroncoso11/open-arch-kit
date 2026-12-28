// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { setupDom } from '../../../test/setup-dom';

setupDom();

beforeAll(() => {
  document.documentElement.lang = 'en';
  vi.resetModules();
});

afterAll(() => {
  document.documentElement.lang = '';
});

it('shows the steps in English', async () => {
  const [{ stage, FLOW }, { AnimationPanel }] = await Promise.all([import('../canvas-fixture'), import('./AnimationPanel')]);
  stage({ ...FLOW, animate: { steps: [{ ids: ['a'] }, { ids: ['b', 'gone'] }] } });
  render(<AnimationPanel />);
  expect(screen.getByRole('complementary', { name: 'Animation' })).toBeTruthy();
  expect(screen.getByText('2 steps')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Step 2: B, gone (does not exist)' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Step 1: A' }));
  expect(screen.getByRole('spinbutton', { name: 'Pause' }).getAttribute('aria-valuetext')).toBe('1.7 s');
  await userEvent.click(screen.getByRole('button', { name: 'Move step 1 down' }));
  expect(screen.getByRole('status').textContent).toBe('Step 1 is now step 2.');
  expect(screen.getByRole('button', { name: 'Start from the automatic order' })).toBeTruthy();
});

it('shows the actions and the timeline in English', async () => {
  const [{ stage, FLOW }, { AnimationPanel }, { Timeline }, { usePreview }, { useTimeline }] = await Promise.all([import('../canvas-fixture'), import('./AnimationPanel'), import('./Timeline'), import('../../../store/preview'), import('./timeline-store')]);
  useTimeline.setState({ opened: undefined });
  const { svg } = stage({ ...FLOW, format: 2, animate: { steps: [{ actions: [{ do: 'hide', on: ['b'], overMs: 400 }] }] } });
  usePreview.setState({ html: svg.outerHTML });
  render(
    <>
      <AnimationPanel />
      <Timeline />
    </>,
  );
  expect(screen.getByRole('list', { name: 'Actions of step 1' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Add: Send' })).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Timeline' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Hide: B. It starts at 0 s and lasts 0.4 s.' })).toBeTruthy();
});

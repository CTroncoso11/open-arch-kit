// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useMode } from '../sync/mode';
import { countUse } from './analytics';

const send = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'));
beforeEach(() => vi.stubGlobal('fetch', send));
afterEach(() => {
  vi.unstubAllGlobals();
  send.mockClear();
  history.replaceState(null, '', '/');
  useMode.setState({ analytics: undefined });
});

it('sends nothing without a project of the server', () => {
  countUse('login_viewed');
  expect(send).not.toHaveBeenCalled();
});

it('never sends the address, which can have the token of a shared link', () => {
  useMode.setState({ analytics: { key: 'phc_test', host: 'https://eu.i.posthog.com' } });
  history.replaceState(null, '', '/?x=private#/s/secret-token');
  countUse('diagram_created');
  const [url, init] = send.mock.calls[0] ?? [];
  expect(url).toBe('https://eu.i.posthog.com/i/v0/e/');
  expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'origin' });
  expect(JSON.parse(String(init?.body))).toMatchObject({ api_key: 'phc_test', event: 'diagram_created', distinct_id: '$posthog_cookieless', properties: { $cookieless_mode: true, $current_url: `${location.origin}/` } });
  expect(String(init?.body)).not.toMatch(/secret-token|private/);
});

it('a PostHog that does not answer breaks nothing', async () => {
  useMode.setState({ analytics: { key: 'phc_test', host: 'https://eu.i.posthog.com' } });
  send.mockRejectedValueOnce(new TypeError('blocked'));
  expect(() => countUse('signed_up')).not.toThrow();
  await Promise.resolve();
});

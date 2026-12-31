// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloud, CloudError, EVENTS_RETRY_MS, linkUrl } from './cloud';
import { LIVE_TABS } from './live-tabs';
import { DOCS_CHANGED } from '../../../src/sync/protocol.ts';

const respond = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function stub(response: Response): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (): Promise<Response> => response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('cloud client', () => {
  it('me is null without a session', async () => {
    stub(respond({ message: 'Unauthorized' }, 401));
    expect(await cloud.me()).toBeNull();
  });

  it('sends JSON with the session cookie', async () => {
    const fetchMock = stub(respond({ id: 'd1' }, 201));
    expect(await cloud.createDoc({ title: 'A', format: 'json', content: { type: 'flow' } })).toBe('d1');
    expect(fetchMock).toHaveBeenCalledWith('/api/cloud/docs', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'A', format: 'json', content: { type: 'flow' } }),
    });
  });

  it('turns the server message into the error', async () => {
    stub(respond({ statusCode: 403, message: 'Solo el dueño puede borrar', error: 'Forbidden' }, 403));
    const err = await cloud.deleteDoc('d1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudError);
    expect(err).toMatchObject({ status: 403, message: 'Solo el dueño puede borrar' });
  });

  it('falls back to the plain text of an error', async () => {
    stub(new Response('caído', { status: 502 }));
    await expect(cloud.docs()).rejects.toThrow('caído');
  });

  it('rejects an answer that does not match the contract', async () => {
    stub(respond([{ id: 'd1' }]));
    await expect(cloud.docs()).rejects.toThrow();
  });

  it('keeps unknown kinds readable', async () => {
    stub(respond([{ id: 'd1', title: 'A', format: 'oak', kind: 'nuevo', updatedAt: 'x', expiresAt: null, role: 'edit' }]));
    expect((await cloud.docs())[0]?.kind).toBe('flow');
  });

  it('builds share URLs', () => {
    expect(linkUrl({ token: 't1', role: 'view', url: 'https://x/#/s/t1' })).toBe('https://x/#/s/t1');
  });
});

class FakeEventSource extends EventTarget {
  static readonly CLOSED = 2;
  static made: FakeEventSource[] = [];
  readyState = 0;

  constructor(readonly url: string) {
    super();
    FakeEventSource.made.push(this);
  }

  close(): void {
    this.readyState = FakeEventSource.CLOSED;
  }

  emit(type: string, readyState = this.readyState): void {
    this.readyState = readyState;
    this.dispatchEvent(new Event(type));
  }
}

describe('watchDocs', () => {
  afterEach(() => {
    FakeEventSource.made = [];
    vi.useRealTimers();
  });

  it('calls back on each docs-changed and when a dropped stream comes back', () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const onChange = vi.fn();
    const stop = cloud.watchDocs(onChange);
    const [source] = FakeEventSource.made;
    expect(source?.url).toBe('/api/cloud/events');
    source?.emit('open', 1);
    expect(onChange).not.toHaveBeenCalled();
    source?.emit(DOCS_CHANGED);
    expect(onChange).toHaveBeenCalledTimes(1);
    source?.emit('error', 0);
    source?.emit('open', 1);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(FakeEventSource.made).toHaveLength(1);
    stop();
    expect(source?.readyState).toBe(FakeEventSource.CLOSED);
  });

  it('opens a new stream after EVENTS_RETRY_MS when the browser gives up on one, until stopped', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const stop = cloud.watchDocs(() => undefined);
    FakeEventSource.made[0]?.emit('error', FakeEventSource.CLOSED);
    vi.advanceTimersByTime(EVENTS_RETRY_MS - 1);
    expect(FakeEventSource.made).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.made).toHaveLength(2);
    FakeEventSource.made[1]?.emit('error', FakeEventSource.CLOSED);
    stop();
    vi.advanceTimersByTime(EVENTS_RETRY_MS);
    expect(FakeEventSource.made).toHaveLength(2);
  });

  it('a tab hidden behind many others lets its stream go, and asks for the list again when it is seen', () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const channels: { onmessage: ((ev: { data: unknown }) => void) | undefined }[] = [];
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        onmessage: ((ev: { data: unknown }) => void) | undefined;
        constructor() {
          channels.push(this);
        }
        postMessage(): void {}
        close(): void {}
      },
    );
    let isHidden = false;
    const hidden = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => isHidden);
    const onChange = vi.fn();
    const stop = cloud.watchDocs(onChange);
    FakeEventSource.made[0]?.emit('open', 1);
    isHidden = true;
    for (let i = 0; i < LIVE_TABS; i++) channels[0]?.onmessage?.({ data: `tab-${i}` });
    expect(FakeEventSource.made[0]?.readyState).toBe(FakeEventSource.CLOSED);
    isHidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(FakeEventSource.made).toHaveLength(2);
    FakeEventSource.made[1]?.emit('open', 1);
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    hidden.mockRestore();
  });

  it('does nothing where there is no EventSource', () => {
    vi.stubGlobal('EventSource', undefined);
    expect(() => cloud.watchDocs(() => undefined)()).not.toThrow();
  });
});

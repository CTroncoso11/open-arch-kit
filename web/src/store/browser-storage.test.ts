// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { keptFields, readLocal, readTab, writeLocal, writeTab } from './browser-storage';

const block = (): void => {
  for (const area of ['localStorage', 'sessionStorage'] as const) {
    vi.spyOn(window, area, 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
  }
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('a browser that gives no storage', () => {
  it('forgets without throwing, and the tab still has it until the page goes', () => {
    block();
    expect(writeLocal('oak-x', '1')).toBe(false);
    expect(readLocal('oak-x')).toBeUndefined();
    expect(writeTab('oak-x', '1')).toBe(false);
    expect(readTab('oak-x')).toBe('1');
    writeTab('oak-x', undefined);
    expect(readTab('oak-x')).toBeUndefined();
  });

  it('opens a file all the same', async () => {
    block();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"type":"flow"}')));
    const { useWorkspace } = await import('./workspace');
    const { useDoc } = await import('./doc');
    useWorkspace.setState({ ready: true, dir: '/work' });
    useWorkspace.getState().select('a.json');
    await vi.waitFor(() => expect(useDoc.getState()).toMatchObject({ file: 'a.json', text: '{"type":"flow"}', loading: false }));
    useDoc.getState().setAutosave(false);
    expect(useDoc.getState().autosave).toBe(false);
  });
});

describe('the kept fields of a store', () => {
  const store = () =>
    create<{ kept: number; other: number }>()(persist(() => ({ kept: 0, other: 0 }), { name: 'oak-test', storage: keptFields(), partialize: ({ kept }) => ({ kept }) }));

  it('are written when one changes, and not on every set', () => {
    const use = store();
    use.setState({ kept: 1 });
    const write = vi.spyOn(Storage.prototype, 'setItem');
    for (let i = 1; i <= 100; i++) use.setState({ other: i });
    expect(write).not.toHaveBeenCalled();
    use.setState({ kept: 2 });
    expect(write).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem('oak-test') ?? '')).toEqual({ state: { kept: 2 }, version: 0 });
    expect(store().getState().kept).toBe(2);
  });

  it('do not stop the store when the storage is full, and are tried again', () => {
    const use = store();
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => use.setState({ kept: 3 })).not.toThrow();
    write.mockRestore();
    use.setState({ other: 1 });
    expect(localStorage.getItem('oak-test')).toContain('"kept":3');
  });
});

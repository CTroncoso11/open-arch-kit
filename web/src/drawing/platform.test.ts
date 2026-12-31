import { describe, expect, it, vi } from 'vitest';
import { platform as nodePlatform } from 'oak-format/engine/platform/node.js';
import { platform as browserPlatform } from './platform';

const loaded = vi.hoisted(() => vi.fn());
vi.mock('./elk-engine', () => {
  loaded();
  return { browserElk: async (graph: unknown) => graph };
});

describe('browser platform', () => {
  it('brings what runs the layout engine with the first graph, and not before', async () => {
    expect(loaded).not.toHaveBeenCalled();
    const graph = { id: 'root' };
    expect(await browserPlatform.elk(graph)).toBe(graph);
    expect(loaded).toHaveBeenCalledOnce();
  });

  it('bundles the same theme CSS and symbol defs as Node, byte for byte', () => {
    const node = nodePlatform.theme();
    const browser = browserPlatform.theme();
    expect(browser.css).toBe(node.css);
    expect(browser.defs).toBe(node.defs);
  });

  it('keeps the drawing language while a drawing runs and refuses overlapping drawings', async () => {
    const seen: Array<string | undefined> = [];
    await browserPlatform.lang.run('en', () => {
      seen.push(browserPlatform.lang.current());
      return Promise.resolve().then(() => {
        seen.push(browserPlatform.lang.current());
      });
    });
    expect(seen).toEqual(['en', 'en']);
    expect(browserPlatform.lang.current()).toBeUndefined();

    let release: () => void = () => undefined;
    const pending = browserPlatform.lang.run(
      'es',
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    expect(() => browserPlatform.lang.run('en', () => 1)).toThrow();
    release();
    await pending;
    expect(browserPlatform.lang.current()).toBeUndefined();
  });

  it('keeps absolute file paths intact and resolves relative ones from the base', () => {
    const { files } = browserPlatform;
    expect(files.resolve('notes', '/shared/other.json')).toBe('/shared/other.json');
    expect(files.resolve('notes', 'C:\\docs\\other.json')).toBe('C:\\docs\\other.json');
    expect(files.resolve('notes', '\\\\server\\share\\other.json')).toBe('\\\\server\\share\\other.json');
    expect(files.resolve('notes', 'other.json')).toBe('notes/other.json');
    expect(files.resolve('notes', '../other.json')).toBe('other.json');
    expect(files.resolve('/root/notes', '../other.json')).toBe('/root/other.json');
  });
});

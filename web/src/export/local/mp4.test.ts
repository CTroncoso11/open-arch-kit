// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { supportsMp4 } from './mp4';

const WEB_SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) out.push(path);
  }
  return out;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('supportsMp4', () => {
  it('is false without VideoEncoder', async () => {
    vi.stubGlobal('VideoEncoder', undefined);
    expect(await supportsMp4()).toBe(false);
  });

  it('checks the exact H.264 codec with VideoEncoder.isConfigSupported', async () => {
    const isConfigSupported = vi.fn(async () => ({ supported: true }));
    vi.stubGlobal('VideoEncoder', { isConfigSupported });

    expect(await supportsMp4()).toBe(true);
    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'avc1.424016', width: 640, height: 360 });
  });

  it('is false when the codec is not supported or the check fails', async () => {
    vi.stubGlobal('VideoEncoder', { isConfigSupported: vi.fn(async () => ({ supported: false })) });
    expect(await supportsMp4()).toBe(false);

    vi.stubGlobal('VideoEncoder', { isConfigSupported: vi.fn(async () => Promise.reject(new Error('nope'))) });
    expect(await supportsMp4()).toBe(false);
  });

  it('checks the real frame size and the H.264 level it needs', async () => {
    vi.stubGlobal('navigator', { vendor: 'Google Inc.', userAgent: 'Mozilla/5.0 Chrome/120.0.0.0' });
    const isConfigSupported = vi.fn(async (config: { codec: string }) => ({ supported: config.codec !== 'avc1.64003c' }));
    vi.stubGlobal('VideoEncoder', { isConfigSupported });

    expect(await supportsMp4(6364, 2786)).toBe(false);
    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'avc1.64003c', width: 6364, height: 2786 });

    expect(await supportsMp4(2718, 1460)).toBe(true);
    expect(isConfigSupported).toHaveBeenCalledWith({ codec: 'avc1.640032', width: 2718, height: 1460 });
  });

  it('probes odd frame sizes after cropping them to even', async () => {
    vi.stubGlobal('navigator', { vendor: 'Google Inc.', userAgent: 'Mozilla/5.0 Chrome/120.0.0.0' });
    const isConfigSupported = vi.fn(async () => ({ supported: true }));
    vi.stubGlobal('VideoEncoder', { isConfigSupported });

    expect(await supportsMp4(1359, 730)).toBe(true);
    expect(isConfigSupported).toHaveBeenCalledWith(expect.objectContaining({ width: 1358, height: 730 }));
  });
});

describe('mediabunny loading', () => {
  it('is never a static import, so it stays out of the main bundle', () => {
    const files = sourceFiles(WEB_SRC);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect(source, relative(WEB_SRC, file)).not.toMatch(/(?:from\s+['"]mediabunny['"]|import\s+['"]mediabunny['"])/);
    }
    const mp4 = readFileSync(join(WEB_SRC, 'src', 'export', 'local', 'mp4.ts'), 'utf8');
    expect(mp4).toContain("await import('mediabunny')");
  });
});

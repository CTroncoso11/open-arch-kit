import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { build, normalizePath } from 'vite';
import { browserPlatform, targetsPlatformIndex } from './browser-platform';

const PLATFORM_INDEX = normalizePath(createRequire(import.meta.url).resolve('oak-format/engine/platform/index.js'));
const BROWSER_PLATFORM = normalizePath(fileURLToPath(new URL('../src/drawing/platform.ts', import.meta.url)));

describe('targetsPlatformIndex', () => {
  it('recognizes the platform index by absolute path and from relative importers', () => {
    expect(targetsPlatformIndex(PLATFORM_INDEX, undefined)).toBe(true);
    expect(targetsPlatformIndex('oak-format/engine/platform/index.js', undefined)).toBe(true);
    expect(targetsPlatformIndex('./platform/index.js', join(dirname(dirname(PLATFORM_INDEX)), 'theme.js'))).toBe(true);
    expect(targetsPlatformIndex('../platform/index.js', join(dirname(dirname(PLATFORM_INDEX)), 'render', 'graph.js'))).toBe(true);
    expect(targetsPlatformIndex('../platform/index.js', join(dirname(dirname(PLATFORM_INDEX)), 'render', 'graph.js') + '?v=2')).toBe(true);
  });

  it('ignores other modules, bare specifiers and relative imports from virtual modules', () => {
    expect(targetsPlatformIndex('./node.js', join(dirname(PLATFORM_INDEX), 'index.js'))).toBe(false);
    expect(targetsPlatformIndex('oak-format/engine/platform/node.js', undefined)).toBe(false);
    expect(targetsPlatformIndex('./platform/index.js', '\0virtual:test')).toBe(false);
    expect(targetsPlatformIndex('../src/platform/index.ts', '/some/other/file.ts')).toBe(false);
  });
});

describe('browserPlatform plugin', () => {
  it('replaces the platform index in a build', async () => {
    vi.stubEnv('VITEST', '');
    try {
      const result = await build({
        configFile: false,
        root: fileURLToPath(new URL('..', import.meta.url)),
        publicDir: false,
        logLevel: 'silent',
        plugins: [
          browserPlatform(),
          {
            name: 'oak-test-platform-entry',
            resolveId(id) {
              return id === 'virtual:platform-entry' ? '\0virtual:platform-entry' : null;
            },
            load(id) {
              return id === '\0virtual:platform-entry'
                ? `import { platform } from ${JSON.stringify(PLATFORM_INDEX)}; console.log(platform); export const marker = platform;`
                : null;
            },
          },
        ],
        build: {
          write: false,
          minify: false,
          rollupOptions: { input: 'virtual:platform-entry', output: { format: 'es' } },
        },
      });
      const outputs = Array.isArray(result) ? result : 'output' in result ? [result] : [];
      let code = '';
      for (const output of outputs) {
        for (const item of output.output) {
          if (item.type === 'chunk') code += item.code;
        }
      }
      expect(code).toContain('The drawing language is already in use.');
      expect(code).not.toContain('AsyncLocalStorage');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('resolves the platform index to the browser platform when enabled', async () => {
    vi.stubEnv('VITEST', '');
    try {
      const resolveId = browserPlatform().resolveId;
      if (typeof resolveId !== 'function') throw new Error('The plugin has no resolveId hook.');
      const hook: (source: string, importer: string | undefined) => unknown = resolveId;
      expect(await hook(PLATFORM_INDEX, undefined)).toBe(BROWSER_PLATFORM);
      expect(await hook('./platform/index.js', join(dirname(dirname(PLATFORM_INDEX)), 'theme.js'))).toBe(BROWSER_PLATFORM);
      expect(await hook('./node.js', join(dirname(PLATFORM_INDEX), 'index.js'))).toBeNull();
      vi.stubEnv('VITEST', '1');
      expect(await hook(PLATFORM_INDEX, undefined)).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

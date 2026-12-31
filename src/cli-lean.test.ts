import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { staticGraph } from 'oak-format/engine/testing/import-graph.js';

const SRC = dirname(fileURLToPath(import.meta.url));

function graphOf(entry: string): { modules: string[]; packages: string[] } {
  const { modules, packages } = staticGraph(`${SRC}/${entry}`, { base: SRC });
  return { modules, packages };
}

describe('CLI start-up', () => {
  it('loads each command when it runs, so the entry point only parses arguments', () => {
    expect(graphOf('cli.ts')).toEqual({ modules: ['cli-args.ts', 'cli.ts'], packages: [] });
  });

  it('keeps the serve parent, which only waits for the server, free of the renderer and the live panel', () => {
    expect(graphOf('serve.ts')).toEqual({ modules: ['brand.ts', 'net.ts', 'root.ts', 'serve.ts'], packages: ['zod'] });
  });

  it('starts no command with puppeteer loaded: only the first browser brings it', () => {
    for (const entry of ['mcp.ts', 'api.ts', 'live.ts', 'cli-options.ts', 'convert-to.ts', 'read-source.ts']) expect(graphOf(entry).packages, entry).not.toContain('puppeteer-core');
  });
});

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
});

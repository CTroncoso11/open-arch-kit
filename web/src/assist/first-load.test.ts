import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { staticGraph } from 'oak-format/engine/testing/import-graph.js';
import { ENGINE_ALIASES } from '../../../src/test-utils/engine-package.ts';

const WEB_SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = join(WEB_SRC, '..', '..');

describe('the first load of the app', () => {
  it('has the store of the assistant, and nothing of what a request needs', () => {
    const { modules, packages } = staticGraph(join(WEB_SRC, 'main.tsx'), { base: ROOT, aliases: { ...ENGINE_ALIASES, 'oak-sync': join(ROOT, 'src/sync/index.ts') } });
    expect(modules).toContain('web/src/store/assist.ts');
    const waits = /^web\/src\/assist\/(run|merge|find|guide|transport|progress)\.ts$|^src\/assist\/(ask|prompt|validate|guide-book|command-help)\.ts$|^src\/icon-match\.ts$/;
    expect(modules.filter((module) => waits.test(module))).toEqual([]);
    expect(packages).not.toContain('yjs');
    expect(packages).not.toContain('effect');
  });
});

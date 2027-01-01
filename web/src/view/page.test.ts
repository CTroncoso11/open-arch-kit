import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { staticGraph } from 'oak-format/engine/testing/import-graph.js';
import { describe, expect, it } from 'vitest';
import { ENGINE_ALIASES } from '../../../src/test-utils/engine-package.ts';

const VIEW = dirname(fileURLToPath(import.meta.url));
const WEB = join(VIEW, '..', '..');

describe('the page to view', () => {
  it('has the place of its meta tags and no inline script or style, which its policy refuses', () => {
    const html = readFileSync(join(WEB, 'view.html'), 'utf8');
    expect(html).toContain('<!--oak:meta-->');
    expect(html).not.toMatch(/<script(?![^>]*\ssrc=)|<style|\sstyle=|\son\w+=/i);
  });

  it('imports nothing of the editor but the choice of the language and the page of an address', () => {
    const { modules, packages } = staticGraph(join(VIEW, 'main.ts'), { base: WEB, aliases: ENGINE_ALIASES });
    expect(modules.filter((path) => /^src\/.*\.tsx?$/.test(path)).sort()).toEqual(['src/i18n/detect.ts', 'src/store/page-address.ts', 'src/view/load.ts', 'src/view/main.ts']);
    expect(packages.filter((name) => /^(?:react|react-dom|yjs|zustand)(?:\/|$)/.test(name))).toEqual([]);
  });
});

import { fileURLToPath } from 'node:url';
import { build, type Rolldown } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';

type Chunk = Rolldown.OutputChunk;

const CONFIG = fileURLToPath(new URL('../../../vite.config.ts', import.meta.url));
const YJS = /\/node_modules\/yjs\//;
const EDITOR = /\/components\/(shell\/Workbench|shell\/actions\/catalog|canvas\/(controller|actions)|inspector\/Inspector)\.tsx?$|\/web\/src\/sync\/session\.ts$/;
const CODEC_TEXT = /\/src\/dsl\/|\/node_modules\/jsonc-parser\//;

let chunks: Chunk[] = [];

const idsOf = (chunk: Chunk): string[] => chunk.moduleIds.map((id) => id.replaceAll('\\', '/'));

/** The modules a chunk runs with: its own and those of every chunk it imports statically (fetched with it). */
function staticModules(start: Chunk): string[] {
  const byName = new Map(chunks.map((c) => [c.fileName, c]));
  const seen = new Set<string>();
  const queue = [start];
  const modules: string[] = [];
  for (let chunk = queue.pop(); chunk; chunk = queue.pop()) {
    if (seen.has(chunk.fileName)) continue;
    seen.add(chunk.fileName);
    modules.push(...idsOf(chunk));
    for (const name of chunk.imports) {
      const next = byName.get(name);
      if (next) queue.push(next);
    }
  }
  return modules;
}

function chunkOf(match: (chunk: Chunk) => boolean): Chunk {
  const chunk = chunks.find(match);
  if (!chunk) throw new Error('chunk no encontrado');
  return chunk;
}

describe('production chunks', () => {
  beforeAll(async () => {
    const out = await build({ configFile: CONFIG, logLevel: 'silent', build: { write: false, sourcemap: false } });
    const outputs = Array.isArray(out) ? out : [out];
    chunks = outputs.flatMap((o) => ('output' in o ? o.output : [])).filter((o): o is Chunk => o.type === 'chunk');
  }, 120_000);

  it('the code panel never fetches Yjs: only a collaboration session does', () => {
    const panel = chunkOf((c) => c.facadeModuleId?.endsWith('components/code/CodePanel.tsx') === true);
    expect(staticModules(panel).filter((id) => YJS.test(id))).toEqual([]);
    expect(chunks.some((c) => idsOf(c).some((id) => YJS.test(id)))).toBe(true);
  });

  it('the .oak language and the JSON patcher are their own chunk, outside the first one', () => {
    const entry = chunkOf((c) => c.isEntry && c.name === 'index');
    expect(staticModules(entry).filter((id) => CODEC_TEXT.test(id))).toEqual([]);
    expect(chunkOf((c) => c.facadeModuleId?.endsWith('spec/codec-text.ts') === true).isEntry).toBe(false);
  });

  it('the first chunk, the list, the start screen and the login go without the editor', () => {
    const entry = chunkOf((c) => c.isEntry && c.name === 'index');
    const screens = ['cloud/CloudApp.tsx', 'cloud/CloudLayer.tsx', 'shell/start/StartScreen.tsx'].map((file) => chunkOf((c) => c.facadeModuleId?.endsWith(`components/${file}`) === true));
    for (const chunk of [entry, ...screens]) expect(staticModules(chunk).filter((id) => EDITOR.test(id))).toEqual([]);
  });
});

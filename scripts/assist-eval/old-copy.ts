import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../browser-lab.js';

/** A module of `src` as it was in a commit, from a copy of its own files. */
export async function oldModule(commit: string, copy: string, module: string): Promise<unknown> {
  const dir = join(ROOT, 'out', copy);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    const files = execFileSync('git', ['archive', commit, 'src', 'docs', 'package.json'], { cwd: ROOT, maxBuffer: 1 << 29 });
    execFileSync('tar', ['-x'], { cwd: dir, input: files });
  }
  return import(pathToFileURL(join(dir, 'src', module)).href);
}

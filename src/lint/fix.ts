import { readFile } from 'node:fs/promises';
import type { FixResult } from 'oak-format/engine/visual-lint/fixes.js';
import { writeAtomic } from '../mcp/document.js';
import type { LintEngine } from './engine.js';

/** Writes the patch over what the file has now: the engine refuses it when the text is no longer the one it was made for. */
export async function writeFix(path: string, result: FixResult, engine: LintEngine): Promise<boolean> {
  if (!result.patch) return false;
  await writeAtomic(path, engine.apply(await readFile(path, 'utf8'), result.patch));
  return true;
}

import { platform } from 'oak-format/engine/platform/index.js';
import { SourceError, formatOf, loadSource, sourceFormat } from './source.js';

/** Reads any supported diagram file (.json, .oak, .mmd, .d2, .dsl) into plain spec input, with errors placed on lines. */
export function readSource(path: string): {
  data: unknown;
  losses: string[];
  check: <T>(work: (data: unknown) => T) => T;
  /** Same as check, for errors raised later (e.g. while rendering asynchronously). */
  fail: (err: unknown) => SourceError;
} {
  const text = platform.files.read(path);
  const loaded = loadSource(text, formatOf(path) ?? sourceFormat(text, path));
  if (loaded.errors.length > 0) throw new SourceError(path, loaded.errors);
  return {
    data: loaded.data,
    losses: loaded.losses,
    check: (work) => {
      try {
        return work(loaded.data);
      } catch (err) {
        throw new SourceError(path, loaded.diagnose(err));
      }
    },
    fail: (err) => (err instanceof SourceError ? err : new SourceError(path, loaded.diagnose(err))),
  };
}

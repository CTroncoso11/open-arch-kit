import { describe, expect, it } from 'vitest';
import { canRead } from 'oak-format/engine/read-diagram.js';
import { expectHarmless, filesOf, type Path } from '../test-utils/hostile-files.js';
import { HOSTILE_TEXTS, MARK, PROTOTYPE_NAMES, everything, refusals, withValue } from 'oak-format/engine/test-utils/hostile.js';

describe('names that the file does not have', () => {
  const NAMES: readonly [string, Path, unknown][] = ['constructor', 'nada'].flatMap((name): [string, Path, unknown][] => [
    [name, ['nodes', 0, 'motion'], name],
    [name, ['edges', 1, 'motion'], name],
    [name, ['edges', 0, 'carry'], name],
    [name, ['nodes', 1, 'icon'], `own:${name}`],
    [name, ['packets', 'caja', 'icon'], `own:${name}`],
    [name, ['animate', 'steps', 0, 'actions', 0, 'packet'], name],
    [name, ['animate', 'steps', 0, 'actions', 0, 'then', 0, 'motion'], name],
  ]);
  /** An icon that Oak does not have stops the drawing, as in a box. */
  const NOT_ICONS: readonly [string, Path, unknown][] = ['constructor', 'nada', 'lib:constructor', '__proto__'].map((name) => [name, ['packets', 'caja', 'icon'], name]);
  const IDS: readonly [string, Path, unknown][] = [...PROTOTYPE_NAMES, ...HOSTILE_TEXTS].flatMap((id): [string, Path, unknown][] => [
    [id, ['animate', 'steps', 0, 'actions', 0, 'path'], ['a', id, 'b']],
    [id, ['animate', 'steps', 0, 'actions', 0, 'then', 0, 'on'], id],
    [id, ['animate', 'steps', 0, 'actions', 0, 'then', 1, 'on'], { from: id, to: 'a' }],
    [id, ['animate', 'steps', 2, 'actions', 0, 'on'], [id, { from: 'a', to: id }]],
    [id, ['animate', 'steps', 1, 'ids'], [id]],
    [id, ['animate', 'steps', 1, 'edges'], [{ from: id, to: id }]],
  ]);

  it('never turn the drawing off', async () => {
    for (const [name, path, value] of [...NAMES, ...IDS]) {
      const what = `${path.join('.')} = ${JSON.stringify(value)}`;
      const file = withValue(everything(), path, value);
      expect(canRead(file), what).toBe(true);
      for (const [format, out] of Object.entries(await filesOf(file, ['svg-animated', 'html']))) {
        expectHarmless(format, out, what);
        if (HOSTILE_TEXTS.some((text) => text === name)) expect(out, what).not.toContain(MARK);
      }
    }
  });

  it('are a mistake where the file is written', () => {
    for (const [, path, value] of [...NAMES, ...NOT_ICONS, ...IDS]) {
      if (path[2] !== undefined && ['ids', 'edges'].includes(String(path.at(-1)))) continue;
      const place = path.join('.');
      expect(refusals(withValue(everything(), path, value)).some((found) => found.path.startsWith(place)), `${place} = ${JSON.stringify(value)}`).toBe(true);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { canRead } from 'oak-format/engine/read-diagram.js';
import { expectHarmless, filesOf } from '../test-utils/hostile-files.js';
import { EVIL, HOSTILE_SVGS } from 'oak-format/engine/test-utils/hostile-svgs.js';
import { everything, expectQuick, withValue } from 'oak-format/engine/test-utils/hostile.js';

describe('an own icon that wants to do more than draw', () => {
  it.each(Object.entries(HOSTILE_SVGS))('%s', async (_name, svg) => {
    const file = withValue(everything(), ['icons', 'caja'], svg);
    await expectQuick(async () => {
      if (!canRead(file)) return;
      for (const [format, out] of Object.entries(await filesOf(file))) {
        expectHarmless(format, out, svg.slice(0, 200));
        expect(out).not.toContain('oakHit');
        expect(out).not.toContain(EVIL);
      }
    }, 5000);
  });
});

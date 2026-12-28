import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ENGINE_LIB } from '../src/test-utils/engine-package.js';
import { brandNotice } from './brand-notice.js';
import { OAK_FORMAT_ENGINE } from './oak-format-dir.js';

const HOME = process.env.OAK_FORMAT_DIR === undefined ? ENGINE_LIB : OAK_FORMAT_ENGINE;

/** Write the file again with `OAK_FORMAT_DIR=../oak-format npx vitest run scripts/brand-notice.test.ts -u`. */
it('the list of brand licences is the one of the icons that Oak carries', async () => {
  const about = join(createRequire(import.meta.url).resolve('simple-icons'), '..', 'package.json');
  const { version }: { version: string } = JSON.parse(readFileSync(about, 'utf8'));
  await expect(brandNotice(version)).toMatchFileSnapshot(join(HOME, 'notices/icons/si.md'));
});

it('names each icon with a licence of its own, and none that Oak leaves out', () => {
  const notice = brandNotice('1');
  const rows = [...notice.matchAll(/^\| `si:([\w-]+)` \| .* \| \[[^\]]+\]\(https?:[^)]+\) \| <https?:[^>]+> \|$/gm)].map(([, slug]) => slug);
  expect(rows).toEqual(expect.arrayContaining(['angular', 'misskey', 'robotframework', 'webpack']));
  expect(notice).toContain(`For ${rows.length} of them`);
  expect(notice.match(/^\| `si:/gm)).toHaveLength(rows.length);
  expect(notice).not.toMatch(/-NC|-ND|GPL|`si:(?:lemmy|pleroma|dify)`/);
});

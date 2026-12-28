import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { iconManifest, iconShardFile } from 'oak-format/engine/icon-libs.js';
import { ENGINE_ICONS } from './engine-package.js';

/** oak-format carries its library icons only in the files of the browser: here they are written as each library has them, when they are not there. */
export function writeLostBodies(to: string): void {
  for (const { id, status, shards } of iconManifest().libs) {
    if (status !== 'ready') continue;
    for (let n = 0; n < shards; n++) {
      const name = `bodies-${n}.json`;
      if (existsSync(join(ENGINE_ICONS, id, name))) continue;
      const icons = iconShardFile(id, n);
      if (!icons) throw new Error(`oak-format has no icons for ${id}, file ${n}`);
      mkdirSync(join(to, id), { recursive: true });
      writeFileSync(join(to, id, name), `${JSON.stringify(icons)}\n`);
    }
  }
}

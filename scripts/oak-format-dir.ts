import { join, resolve } from 'node:path';
import { ROOT } from '../src/root.js';

/** What the scripts write goes where its home is, the oak-format repository; the installed package gets it with its next build. */
export const OAK_FORMAT_ENGINE = resolve(ROOT, process.env.OAK_FORMAT_DIR ?? '../oak-format', 'engine');
export const OAK_FORMAT_ASSETS = join(OAK_FORMAT_ENGINE, 'assets');

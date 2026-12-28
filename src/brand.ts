import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** The command, the data folders and the MCP server keep this name; people read "Oak". */
export const PRODUCT = 'open-arch-kit';
/** The name before the rename: only the folders that already hold someone's data keep it. */
export const LEGACY_PRODUCT = 'diagram-kit';

/** `current`, unless only `legacy` exists: installs from before the rename keep their data where it is, uncopied. */
export const preferCurrent = (current: string, legacy: string): string => (!existsSync(current) && existsSync(legacy) ? legacy : current);

/** `.<product><suffix>` in `base`, or the legacy one when only that exists. */
export const productPath = (base: string, suffix = ''): string => preferCurrent(join(base, `.${PRODUCT}${suffix}`), join(base, `.${LEGACY_PRODUCT}${suffix}`));

/** Default data folder of the collaborative server: ./.open-arch-kit-data (./.diagram-kit-data if only that exists). */
export const defaultDataDir = (base = process.cwd()): string => productPath(resolve(base), '-data');

/** Where a live server announces itself to other processes (MCP), unless an env variable names the file. */
export const defaultDiscoveryFile = (base = tmpdir()): string => join(base, `${PRODUCT}-live.json`);

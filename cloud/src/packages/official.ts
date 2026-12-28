import { Logger } from '@nestjs/common';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Db } from '../db/client.js';
import { packages } from '../db/schema.js';
import { errorMessage } from '../http.js';
import { openPack } from './pack-text.js';
import { OFFICIAL, at, saveVersion } from './rows.js';

const EXTENSION = '.oakpack';

async function loadFile(db: Db, dir: string, file: string): Promise<void> {
  const pack = openPack(await readFile(join(dir, file), 'utf8'), (author) => author || 'Oak');
  const expected = `${OFFICIAL}/${file.slice(0, -EXTENSION.length)}`;
  if (`${pack.owner}/${pack.name}` !== expected) throw new Error(`el paquete debe llamarse ${expected}`);
  await db.transaction(async (tx) => {
    const [kept] = await tx.select({ latestVersion: packages.latestVersion }).from(packages).where(at(pack.owner, pack.name)).for('update').limit(1);
    if (kept && pack.version <= kept.latestVersion) return;
    await saveVersion(tx, { pack, ownerUserId: null, description: '', notes: '', basedOn: null, level: 'public', teamId: null });
  });
}

/** The packages made by Oak: the versions of `dir` that the database does not have yet. A file with a fault is told and does not stop the server. */
export async function loadOfficial(db: Db, dir: string): Promise<void> {
  const logger = new Logger('packages');
  const files = await readdir(dir).catch((err: unknown) => {
    logger.warn(`Sin paquetes oficiales: ${errorMessage(err)}`);
    return [];
  });
  for (const file of files.filter((name) => name.endsWith(EXTENSION)).sort()) {
    await loadFile(db, dir, file).catch((err: unknown) => logger.warn(`No se pudo cargar el paquete oficial ${file}: ${errorMessage(err)}`));
  }
}

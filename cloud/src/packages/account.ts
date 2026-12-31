import { setImmediate } from 'node:timers/promises';
import { and, count, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { packageLikes, packageVersions, packages, users, type PackageRow, type PackageVersionRow } from '../db/schema.js';
import { signedBy } from './pack-text.js';
import { OFFICIAL, about, at } from './rows.js';
import { searchTextOf } from './search.js';

/** Who signs in the files the public packages of an account that is gone. */
const ANONYMOUS = 'somebody';

async function forgetAuthor(tx: Db, userIds: string[]): Promise<void> {
  const kept = await tx.select().from(packages).where(inArray(packages.ownerUserId, userIds));
  for (const { owner, name, title, description } of kept) {
    await tx
      .update(packages)
      .set({ ownerUserId: null, author: ANONYMOUS, search: searchTextOf({ owner, name, title, author: '', description }) })
      .where(at(owner, name));
  }
}

/** The text of a version to show: never with the name of a person who is gone, also before `signAnonymous` gets to it. */
export const shownText = ({ text, isAnonymous }: Pick<PackageVersionRow, 'text' | 'isAnonymous'>, { owner, ownerUserId }: Pick<PackageRow, 'owner' | 'ownerUserId'>): string =>
  ownerUserId !== null || owner === OFFICIAL || isAnonymous ? text : signedBy(text, ANONYMOUS);

/**
 * Writes the versions that people who are gone published without their name. Reading and writing one of 145 KB takes
 * more than 20 ms, so it goes one at a time and lets the other requests pass in between.
 */
export async function signAnonymous(db: Db): Promise<void> {
  const named = and(isNull(packages.ownerUserId), ne(packages.owner, OFFICIAL), eq(packageVersions.isAnonymous, false));
  for (;;) {
    const [kept] = await db
      .select({ owner: packageVersions.owner, name: packageVersions.name, version: packageVersions.version, text: packageVersions.text })
      .from(packageVersions)
      .innerJoin(packages, and(eq(packages.owner, packageVersions.owner), eq(packages.name, packageVersions.name)))
      .where(named)
      .limit(1);
    if (!kept) return;
    const text = signedBy(kept.text, ANONYMOUS);
    await db
      .update(packageVersions)
      .set({ text, bytes: Buffer.byteLength(text), isAnonymous: true })
      .where(and(about(packageVersions, kept.owner, kept.name), eq(packageVersions.version, kept.version)));
    await setImmediate();
  }
}

/** Deletes the accounts with their likes and all their packages but the public ones, that stay without the name of a person. */
export async function deleteAccounts(db: Db, userIds: string[]): Promise<void> {
  if (userIds.length === 0) return;
  await db.transaction(async (tx) => {
    const given = tx
      .select({ owner: packageLikes.owner, name: packageLikes.name, likes: count().as('given_likes') })
      .from(packageLikes)
      .where(inArray(packageLikes.userId, userIds))
      .groupBy(packageLikes.owner, packageLikes.name)
      .as('given');
    await tx
      .update(packages)
      .set({ likes: sql`${packages.likes} - ${given.likes}` })
      .from(given)
      .where(and(eq(packages.owner, given.owner), eq(packages.name, given.name)));
    await tx.delete(packages).where(and(inArray(packages.ownerUserId, userIds), ne(packages.level, 'public')));
    await forgetAuthor(tx, userIds);
    await tx.delete(users).where(inArray(users.id, userIds));
  });
}

import { and, count, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { packageLikes, packageVersions, packages, users } from '../db/schema.js';
import { signedBy } from './pack-text.js';
import { about, at } from './rows.js';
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
    const published = await tx.select({ version: packageVersions.version, text: packageVersions.text }).from(packageVersions).where(about(packageVersions, owner, name));
    for (const { version, text } of published) {
      await tx
        .update(packageVersions)
        .set({ text: signedBy(text, ANONYMOUS) })
        .where(and(about(packageVersions, owner, name), eq(packageVersions.version, version)));
    }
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

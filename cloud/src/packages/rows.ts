import { NotFoundException } from '@nestjs/common';
import { and, eq, exists, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { PACKAGE_NAME } from 'oak-format/engine/model/four/limits.js';
import type { PackageSummary } from '../../../src/cloud-api.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import type { Session } from '../auth/sessions.service.js';
import type { Db } from '../db/client.js';
import { newToken } from '../ids.js';
import { packageFavourites, packageLikes, packageReports, packageVersions, packages, teamMembers, type PackageRow } from '../db/schema.js';
import { searchTextOf } from './search.js';
import type { PackText } from './pack-text.js';

/** The owner of the packages made by Oak. */
export const OFFICIAL = 'oak';

export const packageNotFound = (): NotFoundException => new NotFoundException(cloudTexts().packages.notFound);

/** A guest is as somebody without an account. */
export const accountOf = (session: Session | undefined): string | undefined => (session && session.user.kind !== 'guest' ? session.user.id : undefined);

type OfPackage = Record<'owner' | 'name', AnyPgColumn>;

/** The rows of `table` about this package. What cannot be a name is not looked for. */
export function about(table: OfPackage, owner: string, name: string): SQL | undefined {
  if (!PACKAGE_NAME.test(`${owner}/${name}`)) throw packageNotFound();
  return and(eq(table.owner, owner), eq(table.name, name));
}
export const at = (owner: string, name: string): SQL | undefined => about(packages, owner, name);

const isTrue = (condition: SQL | undefined): SQL<boolean> => sql<boolean>`((${condition}) is true)`;
const NEVER = sql<boolean>`false`;

const heldBy = (db: Db, table: typeof packageLikes | typeof packageFavourites, account: string | undefined, also?: SQL): SQL<boolean> =>
  account === undefined
    ? NEVER
    : isTrue(
        exists(
          db
            .select({ one: sql`1` })
            .from(table)
            .where(and(eq(table.userId, account), eq(table.owner, packages.owner), eq(table.name, packages.name), also)),
        ),
      );
export const favouriteOf = (db: Db, account: string | undefined): SQL<boolean> => heldBy(db, packageFavourites, account);

/** Kept as a favourite with the key that the package has now. */
const keptWithItsKey = (db: Db, account: string | undefined): SQL<boolean> => heldBy(db, packageFavourites, account, eq(packageFavourites.linkKey, packages.linkKey));

/** Packages of a team where the account is a member now. */
export const ofTeamsOf = (db: Db, account: string): SQL | undefined =>
  and(
    eq(packages.level, 'team'),
    exists(
      db
        .select({ one: sql`1` })
        .from(teamMembers)
        .where(and(eq(teamMembers.teamId, packages.teamId), eq(teamMembers.userId, account))),
    ),
  );

/**
 * Who sees a package: its author always; the others by its level, and nobody else while it is hidden. One that was taken
 * away is for nobody. The key of a link is not looked at here: see `opensWithKey`.
 */
export const visibleTo = (db: Db, account: string | undefined): SQL<boolean> =>
  isTrue(
    and(
      isNull(packages.removedAt),
      or(
        account === undefined ? undefined : eq(packages.ownerUserId, account),
        and(eq(packages.hidden, false), or(eq(packages.level, 'public'), and(eq(packages.level, 'link'), keptWithItsKey(db, account)), account === undefined ? undefined : ofTeamsOf(db, account))),
      ),
    ),
  );

/** Packages that a key opens; whether it is the right one is compared outside the database, in constant time. */
export const opensWithKey = and(isNull(packages.removedAt), eq(packages.hidden, false), eq(packages.level, 'link'));

/** The key after a change of level: one that goes on in `link` keeps its own, and the others have none. */
export const nextKey = (level: PackageRow['level']): SQL<string | null> | null =>
  level === 'link' ? sql<string | null>`case when ${packages.level} = 'link' and ${packages.linkKey} is not null then ${packages.linkKey} else ${newToken()} end` : null;

/** What the review list has: a private package is only for its author, also here. */
export const reviewable = (db: Db): SQL<boolean> =>
  isTrue(
    and(
      isNull(packages.removedAt),
      ne(packages.level, 'private'),
      or(
        eq(packages.hidden, true),
        exists(
          db
            .select({ one: sql`1` })
            .from(packageReports)
            .where(and(eq(packageReports.owner, packages.owner), eq(packageReports.name, packages.name), eq(packageReports.settled, false))),
        ),
      ),
    ),
  );

/** The columns of a package as an account finds it. */
export const packageFields = (db: Db, account: string | undefined) => ({
  row: packages,
  liked: heldBy(db, packageLikes, account),
  /** One kept with another key does not open the package, so it shows as not kept: keeping it again mends it. */
  favourite: heldBy(db, packageFavourites, account, or(ne(packages.level, 'link'), account === undefined ? undefined : eq(packages.ownerUserId, account), eq(packageFavourites.linkKey, packages.linkKey))),
});
export interface FoundPackage {
  row: PackageRow;
  liked: boolean;
  favourite: boolean;
}

const isMine = (row: PackageRow, account: string | undefined): boolean => account !== undefined && row.ownerUserId === account;

export const summaryOf = ({ row, liked, favourite }: FoundPackage, account: string | undefined): PackageSummary => ({
  owner: row.owner,
  name: row.name,
  title: row.title,
  description: row.description,
  author: row.ownerUserId === null && row.owner !== OFFICIAL ? cloudTexts().packages.somebody : row.author,
  license: row.license,
  level: row.level,
  kinds: row.kinds,
  version: row.latestVersion,
  likes: row.likes,
  uses: row.uses,
  liked,
  favourite,
  mine: isMine(row, account),
  official: row.owner === OFFICIAL,
  available: true,
  updatedAt: row.updatedAt.toISOString(),
  ...(row.level === 'link' && row.linkKey !== null && (isMine(row, account) || favourite) ? { linkKey: row.linkKey } : {}),
});

/** A favourite that was hidden or taken away: only its name is told. */
export const unavailableOf = ({ owner, name }: PackageRow): PackageSummary => ({
  owner,
  name,
  title: '',
  description: '',
  author: '',
  license: '',
  level: 'private',
  kinds: [],
  version: 0,
  likes: 0,
  uses: 0,
  liked: false,
  favourite: true,
  mine: false,
  official: false,
  available: false,
  updatedAt: new Date(0).toISOString(),
});

export interface NewVersion {
  pack: PackText;
  ownerUserId: string | null;
  description: string;
  notes: string;
  basedOn: string | null;
  level: PackageRow['level'];
  teamId: string | null;
}

/** Keeps a version, and the package with what this version says of it. */
export async function saveVersion(tx: Db, { pack, ownerUserId, description, notes, basedOn, level, teamId }: NewVersion): Promise<void> {
  const { owner, name, version, title, author, license, kinds, text } = pack;
  const now = new Date();
  const says = { title, description, author, license, level, teamId, kinds, latestVersion: version, search: searchTextOf({ owner, name, title, author, description }), updatedAt: now };
  await tx
    .insert(packages)
    .values({ owner, name, ownerUserId, ...says, linkKey: level === 'link' ? newToken() : null, createdAt: now })
    .onConflictDoUpdate({ target: [packages.owner, packages.name], set: { ...says, linkKey: nextKey(level) } });
  await tx.insert(packageVersions).values({ owner, name, version, text, notes, basedOn, bytes: Buffer.byteLength(text) });
}

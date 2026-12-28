import { NotFoundException } from '@nestjs/common';
import { and, eq, exists, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { PACKAGE_NAME } from 'oak-format/engine/model/four/limits.js';
import type { PackageSummary } from '../../../src/cloud-api.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import type { Session } from '../auth/sessions.service.js';
import type { Db } from '../db/client.js';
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

const heldBy = (db: Db, table: typeof packageLikes | typeof packageFavourites, account: string | undefined): SQL<boolean> =>
  account === undefined
    ? NEVER
    : isTrue(
        exists(
          db
            .select({ one: sql`1` })
            .from(table)
            .where(and(eq(table.userId, account), eq(table.owner, packages.owner), eq(table.name, packages.name))),
        ),
      );
export const favouriteOf = (db: Db, account: string | undefined): SQL<boolean> => heldBy(db, packageFavourites, account);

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

/** Who sees a package: its author always; the others by its level, and nobody else while it is hidden. One that was taken away is for nobody. */
export const visibleTo = (db: Db, account: string | undefined): SQL<boolean> =>
  isTrue(
    and(
      isNull(packages.removedAt),
      or(
        account === undefined ? undefined : eq(packages.ownerUserId, account),
        and(eq(packages.hidden, false), or(inArray(packages.level, ['public', 'link']), account === undefined ? undefined : ofTeamsOf(db, account))),
      ),
    ),
  );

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
  favourite: favouriteOf(db, account),
});
export interface FoundPackage {
  row: PackageRow;
  liked: boolean;
  favourite: boolean;
}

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
  mine: account !== undefined && row.ownerUserId === account,
  official: row.owner === OFFICIAL,
  available: true,
  updatedAt: row.updatedAt.toISOString(),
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
    .values({ owner, name, ownerUserId, ...says, createdAt: now })
    .onConflictDoUpdate({ target: [packages.owner, packages.name], set: says });
  await tx.insert(packageVersions).values({ owner, name, version, text, notes, basedOn });
}

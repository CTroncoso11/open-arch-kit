import { isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { boolean, customType, foreignKey, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, type AnyPgColumn } from 'drizzle-orm/pg-core';
import type { DocFormat } from '../../../src/sync/index.js';
import type { ConnectionProvider, ConnectorSite, PackageKind, PackageLevel, ReportReason } from '../../../src/cloud-api.js';

export const ROLES = ['view', 'comment', 'edit'] as const;
export type LinkRole = (typeof ROLES)[number];
export type Role = LinkRole | 'owner';
const USER_KINDS = ['local', 'guest', 'google'] as const;
export type UserKind = (typeof USER_KINDS)[number];
export const TEAM_ROLES = ['admin', 'member'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

/** pg returns a Buffer and PGlite a Uint8Array; both are handed out as a plain Uint8Array. */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType: () => 'bytea',
  toDriver: (value) => Buffer.from(value.buffer, value.byteOffset, value.byteLength),
  fromDriver: (value) => new Uint8Array(value),
});

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  kind: text('kind').$type<UserKind>().notNull(),
  name: text('name').notNull(),
  email: text('email'),
  avatar: text('avatar'),
  googleId: text('google_id').unique(),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  'sessions',
  {
    token: text('token').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** The guest this Google session signed in from: its documents stay editable and can be claimed. */
    guestUserId: text('guest_user_id').references(() => users.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('sessions_user_idx').on(t.userId),
    index('sessions_guest_idx').on(t.guestUserId).where(isNotNull(t.guestUserId)),
    index('sessions_expires_idx').on(t.expiresAt),
  ],
);

export const teams = pgTable('teams', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: createdAt(),
});

export const teamMembers = pgTable(
  'team_members',
  {
    teamId: text('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<TeamRole>().notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.userId] }), index('team_members_user_idx').on(t.userId)],
);

/** Invite links to a team; only the sha256 of the token is kept. */
export const invites = pgTable(
  'invites',
  {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    teamId: text('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    role: text('role').$type<TeamRole>().notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('invites_team_idx').on(t.teamId)],
);

export const documents = pgTable(
  'documents',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    format: text('format').$type<DocFormat>().notNull(),
    kind: text('kind').notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    /** The team whose members all edit the document; null: only its owner and links. */
    teamId: text('team_id').references(() => teams.id, { onDelete: 'set null' }),
  },
  (t) => [index('documents_owner_idx').on(t.ownerId), index('documents_team_idx').on(t.teamId), index('documents_expires_idx').on(t.expiresAt).where(isNotNull(t.expiresAt))],
);

export const sessionAccess = pgTable(
  'session_access',
  {
    token: text('token')
      .notNull()
      .references(() => sessions.token, { onDelete: 'cascade' }),
    docId: text('doc_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    role: text('role').$type<LinkRole>().notNull(),
    /** The link that granted `role`: deleting it takes only this access away; the session's role is the highest of its valid links. */
    linkToken: text('link_token')
      .notNull()
      .references(() => shareLinks.token, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.token, t.docId, t.linkToken] }), index('session_access_doc_idx').on(t.docId), index('session_access_link_idx').on(t.linkToken)],
);

export const docUpdates = pgTable(
  'doc_updates',
  {
    docId: text('doc_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    update: bytea('update').notNull(),
    userId: text('user_id'),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.docId, t.seq] })],
);

export const docSnapshots = pgTable(
  'doc_snapshots',
  {
    docId: text('doc_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    uptoSeq: integer('upto_seq').notNull(),
    state: bytea('state').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.docId, t.uptoSeq] })],
);

export const versions = pgTable(
  'versions',
  {
    id: text('id').primaryKey(),
    docId: text('doc_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    auto: boolean('auto').notNull(),
    state: bytea('state').notNull(),
    userId: text('user_id'),
    createdAt: createdAt(),
  },
  (t) => [index('versions_doc_created_idx').on(t.docId, t.createdAt)],
);

export const shareLinks = pgTable(
  'share_links',
  {
    token: text('token').primaryKey(),
    docId: text('doc_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    role: text('role').$type<LinkRole>().notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    /** The places a connector link was copied for; null for a normal link. */
    sites: text('sites').array().$type<ConnectorSite[]>(),
  },
  (t) => [index('share_links_doc_idx').on(t.docId), index('share_links_expires_idx').on(t.expiresAt).where(isNotNull(t.expiresAt)), uniqueIndex('share_links_connector_idx').on(t.docId).where(isNotNull(t.sites))],
);

export const apiTokens = pgTable(
  'api_tokens',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: createdAt(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (t) => [index('api_tokens_user_idx').on(t.userId)],
);

export const connections = pgTable(
  'connections',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').$type<ConnectionProvider>().notNull(),
    workspace: text('workspace'),
    secret: text('secret').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.provider] })],
);

/** An app that registered itself, because it has no address that says who it is. */
export const oauthClients = pgTable(
  'oauth_clients',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    redirectUris: text('redirect_uris').array().notNull(),
    createdAt: createdAt(),
    /** The last day that an account had it; empty until a person lets it in. */
    usedAt: timestamp('used_at', { withTimezone: true }),
  },
  (t) => [index('oauth_clients_unused_idx').on(t.createdAt).where(isNull(t.usedAt))],
);

/** What makes a row of `api_tokens` a connected app: it has short tokens of its own, and goes away with that row. */
export const oauthGrants = pgTable(
  'oauth_grants',
  {
    id: text('id')
      .primaryKey()
      .references(() => apiTokens.id, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull(),
    app: text('app').notNull(),
    /** The address that its tokens are for. */
    resource: text('resource').notNull(),
  },
  (t) => [index('oauth_grants_client_idx').on(t.clientId)],
);

export type OauthTokenKind = 'access' | 'refresh';

export const oauthTokens = pgTable(
  'oauth_tokens',
  {
    hash: text('hash').primaryKey(),
    grantId: text('grant_id')
      .notNull()
      .references(() => oauthGrants.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<OauthTokenKind>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    /** When a refresh token was changed for another: seen again much later, somebody else may have a copy. */
    usedAt: timestamp('used_at', { withTimezone: true }),
    /** With the refresh token itself, it gives the tokens that it was changed for; kept only while the answer may be asked for again. */
    seed: text('seed'),
    /** Hash of the refresh token that was changed for this one; only until the app comes in, which tells that the answer arrived. */
    parent: text('parent'),
  },
  (t) => [index('oauth_tokens_grant_idx').on(t.grantId), index('oauth_tokens_parent_idx').on(t.parent), index('oauth_tokens_expires_idx').on(t.expiresAt)],
);

export const packageOwners = pgTable('package_owners', {
  owner: text('owner').primaryKey(),
  /** Null when the account is gone: the name stays taken. */
  userId: text('user_id')
    .unique()
    .references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

const inCommunity = (t: Record<'level' | 'hidden' | 'removedAt', AnyPgColumn>): SQL => sql`${t.level} = 'public' and not ${t.hidden} and ${t.removedAt} is null`;

export const packages = pgTable(
  'packages',
  {
    owner: text('owner').notNull(),
    name: text('name').notNull(),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    author: text('author').notNull(),
    license: text('license').notNull(),
    level: text('level').$type<PackageLevel>().notNull(),
    /** What opens a package of the level `link`; null in the others. */
    linkKey: text('link_key'),
    teamId: text('team_id').references(() => teams.id, { onDelete: 'set null' }),
    kinds: text('kinds').array().$type<PackageKind[]>().notNull(),
    latestVersion: integer('latest_version').notNull(),
    likes: integer('likes').notNull().default(0),
    uses: integer('uses').notNull().default(0),
    hidden: boolean('hidden').notNull().default(false),
    /** What the reviewer wrote; null when it was hidden by the reports. */
    hiddenReason: text('hidden_reason'),
    answer: text('answer'),
    search: text('search').notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.owner, t.name] }),
    index('packages_owner_user_idx').on(t.ownerUserId),
    index('packages_team_idx').on(t.teamId),
    index('packages_list_idx').on(t.level, t.hidden),
    index('packages_by_likes_idx').on(sql`(${t.likes}::float8) desc`, t.owner, t.name).where(inCommunity(t)),
    index('packages_by_uses_idx').on(sql`(${t.uses}::float8) desc`, t.owner, t.name).where(inCommunity(t)),
    index('packages_by_newest_idx').on(sql`(floor(extract(epoch from ${t.updatedAt} at time zone 'UTC') * 1000)::float8) desc`, t.owner, t.name).where(inCommunity(t)),
  ],
);

export const packageVersions = pgTable(
  'package_versions',
  {
    owner: text('owner').notNull(),
    name: text('name').notNull(),
    version: integer('version').notNull(),
    text: text('text').notNull(),
    notes: text('notes').notNull(),
    basedOn: text('based_on'),
    /** Size of `text` in UTF-8. Null only in what a server of before wrote while this one started. */
    bytes: integer('bytes'),
    /** The text was written again without the name of its author, whose account is gone. */
    isAnonymous: boolean('is_anonymous').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.owner, t.name, t.version] }),
    foreignKey({ columns: [t.owner, t.name], foreignColumns: [packages.owner, packages.name], name: 'package_versions_package_fk' }).onDelete('cascade'),
  ],
);

export type PackageVersionRow = typeof packageVersions.$inferSelect;

export const packageLikes = pgTable(
  'package_likes',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    owner: text('owner').notNull(),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.owner, t.name] }),
    foreignKey({ columns: [t.owner, t.name], foreignColumns: [packages.owner, packages.name], name: 'package_likes_package_fk' }).onDelete('cascade'),
    index('package_likes_package_idx').on(t.owner, t.name),
  ],
);

export const packageFavourites = pgTable(
  'package_favourites',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    owner: text('owner').notNull(),
    name: text('name').notNull(),
    /** The key that opened the package when it was kept. The favourite opens it while that is still its key. */
    linkKey: text('link_key'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.owner, t.name] }),
    foreignKey({ columns: [t.owner, t.name], foreignColumns: [packages.owner, packages.name], name: 'package_favourites_package_fk' }).onDelete('cascade'),
    index('package_favourites_package_idx').on(t.owner, t.name),
  ],
);

export const packageReports = pgTable(
  'package_reports',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    owner: text('owner').notNull(),
    name: text('name').notNull(),
    reason: text('reason').$type<ReportReason>().notNull(),
    text: text('text').notNull(),
    /** A reviewer already decided about it: it does not count again. */
    settled: boolean('settled').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.owner, t.name] }),
    foreignKey({ columns: [t.owner, t.name], foreignColumns: [packages.owner, packages.name], name: 'package_reports_package_fk' }).onDelete('cascade'),
    index('package_reports_package_idx').on(t.owner, t.name),
  ],
);

export const packageBlocks = pgTable('package_blocks', {
  owner: text('owner').primaryKey(),
  blockedBy: text('blocked_by').references(() => users.id, { onDelete: 'set null' }),
  reason: text('reason'),
  createdAt: createdAt(),
});

export const packageUses = pgTable(
  'package_uses',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    owner: text('owner').notNull(),
    name: text('name').notNull(),
    /** `YYYY-MM-DD` in UTC. */
    day: text('day').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.owner, t.name, t.day] }),
    foreignKey({ columns: [t.owner, t.name], foreignColumns: [packages.owner, packages.name], name: 'package_uses_package_fk' }).onDelete('cascade'),
  ],
);

export const schema = {
  users,
  sessions,
  teams,
  teamMembers,
  invites,
  documents,
  sessionAccess,
  docUpdates,
  docSnapshots,
  versions,
  shareLinks,
  apiTokens,
  connections,
  oauthClients,
  oauthGrants,
  oauthTokens,
  packageOwners,
  packages,
  packageVersions,
  packageLikes,
  packageFavourites,
  packageReports,
  packageBlocks,
  packageUses,
};
export type UserRow = typeof users.$inferSelect;
export type DocumentRow = typeof documents.$inferSelect;
export type ConnectionRow = typeof connections.$inferSelect;
export type PackageRow = typeof packages.$inferSelect;

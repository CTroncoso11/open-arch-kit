import { z } from 'zod';
import { linkContentPath } from './link-content.js';
import { DOC_FORMATS } from './sync/doc-formats.js';
import type { JsonObject } from './sync/json-yjs.js';
import { isObject } from 'oak-format/engine/model/model.js';

export { CLOUD_BASE, LinkContentSchema, type LinkContent } from './link-content.js';

const enc = encodeURIComponent;

/** Paths of the cloud REST API, relative to CLOUD_BASE. The web panel and the MCP client both build their requests from these. */
export const cloudPaths = {
  config: '/config',
  me: '/me',
  events: '/events',
  authLocal: '/auth/local',
  authGuest: '/auth/guest',
  authGoogle: '/auth/google',
  authLogout: '/auth/logout',
  docs: '/docs',
  docsOfTeam: (teamId: string): string => `/docs?team=${enc(teamId)}`,
  doc: (id: string): string => `/docs/${enc(id)}`,
  docClaim: (id: string): string => `/docs/${enc(id)}/claim`,
  docTeam: (id: string): string => `/docs/${enc(id)}/team`,
  /** Newest first; with `before`, the ones older than that version. */
  versions: (id: string, before?: string): string => `/docs/${enc(id)}/versions${before === undefined ? '' : `?before=${enc(before)}`}`,
  version: (id: string, versionId: string): string => `/docs/${enc(id)}/versions/${enc(versionId)}`,
  links: (id: string): string => `/docs/${enc(id)}/links`,
  link: (id: string, token: string): string => `/docs/${enc(id)}/links/${enc(token)}`,
  connectorLink: (id: string): string => `/docs/${enc(id)}/connector-link`,
  linkContent: linkContentPath,
  connections: '/connections',
  connection: (provider: ConnectionProvider): string => `/connections/${provider}`,
  connectionStart: (provider: ConnectionProvider): string => `/connections/${provider}/connect`,
  connectionTargets: (provider: ConnectionProvider, query: string): string => `/connections/${provider}/targets?q=${enc(query)}`,
  sendDoc: (id: string): string => `/docs/${enc(id)}/send`,
  openLink: (token: string): string => `/links/${enc(token)}/open`,
  tokens: '/tokens',
  connect: '/connect',
  connectClaim: '/connect/claim',
  connectCode: (code: string): string => `/connect/${enc(code)}`,
  connectApprove: (code: string): string => `/connect/${enc(code)}/approve`,
  token: (id: string): string => `/tokens/${enc(id)}`,
  teams: '/teams',
  team: (id: string): string => `/teams/${enc(id)}`,
  teamLeave: (id: string): string => `/teams/${enc(id)}/leave`,
  teamMembers: (id: string): string => `/teams/${enc(id)}/members`,
  teamMember: (id: string, userId: string): string => `/teams/${enc(id)}/members/${enc(userId)}`,
  teamInvites: (id: string): string => `/teams/${enc(id)}/invites`,
  teamInvite: (id: string, inviteId: string): string => `/teams/${enc(id)}/invites/${enc(inviteId)}`,
  joinTeam: (token: string): string => `/invites/${enc(token)}/join`,
  packages: '/packages',
  packageSearch: (query: PackageQuery): string => `/packages?${new URLSearchParams(Object.entries(query).flatMap(([key, value]): [string, string][] => (value === undefined ? [] : [[key, String(value)]])))}`,
  package: (owner: string, name: string): string => `/packages/${enc(owner)}/${enc(name)}`,
  packageVersion: (owner: string, name: string, version: number): string => `/packages/${enc(owner)}/${enc(name)}/versions/${version}`,
  packageVersions: (owner: string, name: string): string => `/packages/${enc(owner)}/${enc(name)}/versions`,
  packageLike: (owner: string, name: string): string => `/packages/${enc(owner)}/${enc(name)}/like`,
  packageFavourite: (owner: string, name: string): string => `/packages/${enc(owner)}/${enc(name)}/favourite`,
  packageUse: (owner: string, name: string): string => `/packages/${enc(owner)}/${enc(name)}/use`,
  packageReports: (owner: string, name: string): string => `/packages/${enc(owner)}/${enc(name)}/reports`,
  packageKey: (owner: string, name: string): string => `/packages/${enc(owner)}/${enc(name)}/key`,
  packageAnswer: (owner: string, name: string): string => `/packages/${enc(owner)}/${enc(name)}/answer`,
  packageOwner: '/packages-owner',
  packageReview: '/packages-review',
  packageBlocks: '/packages-blocks',
  packageBlock: (owner: string): string => `/packages-blocks/${enc(owner)}`,
  packageDecision: (owner: string, name: string): string => `/packages-review/${enc(owner)}/${enc(name)}`,
} as const;

export const JsonObjectSchema = z.custom<JsonObject>(isObject, 'Se esperaba un objeto JSON');

export const IdSchema = z.object({ id: z.string() });

export const DocRoleSchema = z.enum(['owner', 'edit', 'comment', 'view']);
export type DocRole = z.infer<typeof DocRoleSchema>;

export const TEAM_ROLES = ['member', 'admin'] as const;
export const TeamRoleSchema = z.enum(TEAM_ROLES);
export type TeamRole = z.infer<typeof TeamRoleSchema>;

export const UserKindSchema = z.enum(['local', 'guest', 'google']);
export type UserKind = z.infer<typeof UserKindSchema>;

const TeamRefSchema = z.object({ id: z.string(), name: z.string() });

export const CloudDocRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  format: z.enum(DOC_FORMATS),
  kind: z.string().nullish(),
  updatedAt: z.string(),
  expiresAt: z.string().nullish(),
  role: DocRoleSchema,
  /** The team space the document lives in. */
  team: TeamRefSchema.nullish(),
});
export type CloudDocRow = z.infer<typeof CloudDocRowSchema>;

export const TeamSchema = z.object({ id: z.string(), name: z.string(), role: TeamRoleSchema, members: z.number(), createdAt: z.string() });
export type Team = z.infer<typeof TeamSchema>;

export const MemberSchema = z.object({ id: z.string(), name: z.string(), kind: UserKindSchema, avatar: z.string().nullish(), role: TeamRoleSchema, joinedAt: z.string() });
export type Member = z.infer<typeof MemberSchema>;

export const InviteSchema = z.object({ id: z.string(), role: TeamRoleSchema, createdAt: z.string(), expiresAt: z.string() });
export type Invite = z.infer<typeof InviteSchema>;

export const VersionSchema = z.object({ id: z.string(), name: z.string(), auto: z.boolean(), createdAt: z.string(), author: z.string().nullish(), removable: z.boolean().optional() });
export type Version = z.infer<typeof VersionSchema>;

/** Versions the server lists at once. */
export const VERSIONS_PAGE = 100;

/** `same`: nothing was saved, because the version `id`, which has that name, already holds what the document has now. */
export const SavedVersionSchema = IdSchema.extend({ same: z.string().optional() });
export type SavedVersion = z.infer<typeof SavedVersionSchema>;

/** The answer 409 to a save in a full document: the versions that go if the person agrees, sent back as `replace`. */
export const FullVersionsSchema = z.object({ replaces: VersionSchema.pick({ id: true, name: true, createdAt: true }).array().min(1) });
export type ReplacedVersion = z.infer<typeof FullVersionsSchema>['replaces'][number];

/** The places that take the address of the page to view (`viewUrl`); a document has at most one link for all of them. */
export const CONNECTOR_SITES = ['slack', 'teams', 'jira', 'notion', 'confluence', 'web'] as const;
export const ConnectorSiteSchema = z.enum(CONNECTOR_SITES);
export type ConnectorSite = z.infer<typeof ConnectorSiteSchema>;

export const ConnectorLinkSchema = z.object({ token: z.string(), url: z.string(), sites: ConnectorSiteSchema.array() });
export type ConnectorLink = z.infer<typeof ConnectorLinkSchema>;

/** The places where Oak acts with the person's own account, when the server has the keys of an app there. */
export const CONNECTION_PROVIDERS = ['notion'] as const;
export const ConnectionProviderSchema = z.enum(CONNECTION_PROVIDERS);
export type ConnectionProvider = z.infer<typeof ConnectionProviderSchema>;

/** One for each provider the server offers; `workspace` is the name of the connected one, when the place gives it. */
export const ConnectionSchema = z.object({ provider: ConnectionProviderSchema, connected: z.boolean(), workspace: z.string().nullable() });
export type Connection = z.infer<typeof ConnectionSchema>;

/** A page the diagram can go to. */
export const SendTargetSchema = z.object({ id: z.string(), title: z.string(), icon: z.string().nullable(), url: z.string().nullable() });
export type SendTarget = z.infer<typeof SendTargetSchema>;

/* ---------- packages ---------- */

/** `link` is not in the search: only who has the address sees it. */
export const PACKAGE_LEVELS = ['private', 'team', 'link', 'public'] as const;
const PackageLevelSchema = z.enum(PACKAGE_LEVELS);
export type PackageLevel = z.infer<typeof PackageLevelSchema>;

export const PACKAGE_KINDS = ['styles', 'effects', 'transitions', 'templates', 'icons'] as const;
const PackageKindSchema = z.enum(PACKAGE_KINDS);
export type PackageKind = z.infer<typeof PackageKindSchema>;

export const PACKAGE_ORDERS = ['likes', 'newest', 'uses'] as const;
const PackageOrderSchema = z.enum(PACKAGE_ORDERS);
export type PackageOrder = z.infer<typeof PackageOrderSchema>;

/** `community`: public ones. `mine`: of the account. `team`: of its teams. `favourites`: the ones it keeps, also when they are not available. */
export const PACKAGE_LISTS = ['community', 'mine', 'team', 'favourites'] as const;
const PackageListSchema = z.enum(PACKAGE_LISTS);
export type PackageList = z.infer<typeof PackageListSchema>;

export const PackageQuerySchema = z.object({
  list: PackageListSchema.default('community'),
  q: z.string().max(100).optional(),
  kind: PackageKindSchema.optional(),
  order: PackageOrderSchema.default('likes'),
  cursor: z.string().max(200).optional(),
});
export type PackageQuery = Partial<z.infer<typeof PackageQuerySchema>>;

/** The key of a package of the level `link` goes in this header of each request, never in the address: proxies keep addresses in their logs. */
export const PACKAGE_KEY_HEADER = 'x-oak-package-key';

/** What a list shows of a package. `available` is false for a favourite that was hidden or taken away: only its name is told. */
const PackageSummarySchema = z.object({
  owner: z.string(),
  name: z.string(),
  title: z.string(),
  description: z.string(),
  author: z.string(),
  license: z.string(),
  level: PackageLevelSchema,
  kinds: PackageKindSchema.array(),
  version: z.number(),
  likes: z.number(),
  uses: z.number(),
  liked: z.boolean(),
  favourite: z.boolean(),
  mine: z.boolean(),
  /** Made by Oak. */
  official: z.boolean(),
  available: z.boolean(),
  updatedAt: z.string(),
  /** The key of its link: only for its author, and for who keeps it as a favourite with that key. */
  linkKey: z.string().optional(),
});
export type PackageSummary = z.infer<typeof PackageSummarySchema>;
export const PackagePageSchema = z.object({ items: PackageSummarySchema.array(), cursor: z.string().nullable() });
export type PackagePage = z.infer<typeof PackagePageSchema>;

/** One version, with the text of its `.oakpack`. `latest` is the newest version of the package. */
export const PackageVersionSchema = z.object({
  package: PackageSummarySchema,
  version: z.number(),
  latest: z.number(),
  text: z.string(),
  notes: z.string(),
  createdAt: z.string(),
  /** The package that this one was made from. */
  basedOn: z.string().nullable(),
  /** Only for its author: why it is hidden, and what they answered. */
  hidden: z.object({ reason: z.string(), answer: z.string().nullable() }).nullable(),
});
export type PackageVersion = z.infer<typeof PackageVersionSchema>;
export const PackageVersionRowSchema = z.object({ version: z.number(), notes: z.string(), createdAt: z.string() });
export type PackageVersionRow = z.infer<typeof PackageVersionRowSchema>;

export const PACKAGE_TEXT_MAX = 256 * 1024;
/** `text` is a `.oakpack` whose first line says `owner/name`, the version, the title and the licence. Publishing the next version uses the same call. */
export const PublishPackageSchema = z.object({
  text: z.string().min(1).max(PACKAGE_TEXT_MAX),
  description: z.string().trim().max(500),
  notes: z.string().trim().max(500).default(''),
  level: PackageLevelSchema,
  teamId: z.string().optional(),
  basedOn: z.string().max(100).optional(),
  /** The key of `basedOn`, when it opens with a link. */
  basedOnKey: z.string().max(100).optional(),
  /** «I have the right to share this». */
  rights: z.literal(true),
});
export type PublishPackage = z.input<typeof PublishPackageSchema>;
export const PackageLevelBodySchema = z.object({ level: PackageLevelSchema, teamId: z.string().optional() });

/** The first part of the name of the packages of an account: chosen once. */
export const PackageOwnerSchema = z.object({ owner: z.string().nullable() });
export const PackageOwnerBodySchema = z.object({ owner: z.string().regex(/^[a-z][a-z\d-]{1,39}$/) });
export const PackageLikesSchema = z.object({ likes: z.number(), liked: z.boolean() });

export const REPORT_REASONS = ['copied', 'offensive', 'spam', 'broken', 'other'] as const;
const ReportReasonSchema = z.enum(REPORT_REASONS);
export type ReportReason = z.infer<typeof ReportReasonSchema>;
export const ReportBodySchema = z.object({ reason: ReportReasonSchema, text: z.string().trim().max(1000).default('') });
export const AnswerBodySchema = z.object({ text: z.string().trim().min(1).max(1000) });

/** For the owner of Oak only. */
export const ReviewRowSchema = z.object({
  package: PackageSummarySchema,
  hidden: z.boolean(),
  answer: z.string().nullable(),
  reports: z.object({ reason: ReportReasonSchema, text: z.string(), createdAt: z.string() }).array(),
});
export type ReviewRow = z.infer<typeof ReviewRowSchema>;
const REVIEW_DECISIONS = ['leave', 'hide', 'block'] as const;
export const DecisionBodySchema = z.object({ decision: z.enum(REVIEW_DECISIONS), reason: z.string().trim().max(500).default('') });
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

/** An author that cannot publish. */
export const PackageBlockSchema = z.object({ owner: z.string(), reason: z.string(), createdAt: z.string() });
export type PackageBlock = z.infer<typeof PackageBlockSchema>;

/** The status of an answer when the place no longer accepts the permission: the person has to connect again. */
export const CONNECTION_LOST = 409;

/** The page that shows a diagram to read, alone or inside another page. */
export const viewUrl = (origin: string, token: string): string => `${origin}/e/${enc(token)}`;

export const VersionContentSchema = z.object({ content: JsonObjectSchema });

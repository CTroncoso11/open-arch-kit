import { z } from 'zod';
import { AppAnswerSchema, appRequestPath, AppRequestSchema, ConnectRequestSchema, type AppAnswer, type AppRequest, type ConnectRequest } from '../../../src/connect/contract.ts';
import {
  CLOUD_BASE,
  CloudDocRowSchema,
  cloudPaths,
  CONNECTION_LOST,
  ConnectionSchema,
  ConnectorLinkSchema,
  ConnectorSiteSchema,
  DocRoleSchema,
  IdSchema,
  InviteSchema,
  MemberSchema,
  FullVersionsSchema,
  SavedVersionSchema,
  SendTargetSchema,
  TEAM_ROLES,
  TeamRoleSchema,
  TeamSchema,
  UserKindSchema,
  VersionContentSchema,
  VersionSchema,
  type Connection,
  type ConnectionProvider,
  type ConnectorLink,
  type ConnectorSite,
  type DocRole,
  type Invite,
  type Member,
  type ReplacedVersion,
  type SavedVersion,
  type SendTarget,
  type Team,
  type TeamRole,
  type UserKind,
  type Version,
} from '../../../src/cloud-api.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { parseJson } from './client';
import { FileKindSchema, type EditableFormat, type FileKind } from './schemas';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

export { DocRoleSchema, InviteSchema, MemberSchema, TEAM_ROLES, TeamRoleSchema, TeamSchema, UserKindSchema, VersionSchema };
export type { Connection, ConnectionProvider, SendTarget };
export type { ConnectorLink, ConnectorSite, DocRole, Invite, Member, Team, TeamRole, UserKind, Version };

const BASE = CLOUD_BASE;

export const CloudModeSchema = z.enum(['local', 'cloud']);
export type CloudMode = z.infer<typeof CloudModeSchema>;

export const CloudConfigSchema = z.object({ mode: CloudModeSchema, google: z.boolean(), guestDays: z.number(), apps: z.boolean().default(false), analytics: z.object({ key: z.string(), host: z.string() }).optional() });
export type CloudConfig = z.infer<typeof CloudConfigSchema>;

export const CloudUserSchema = z.object({ id: z.string(), name: z.string(), kind: UserKindSchema, avatar: z.string().nullish() });
export type CloudUser = z.infer<typeof CloudUserSchema>;

export const LINK_ROLES = ['view', 'comment', 'edit'] as const;
export const LinkRoleSchema = z.enum(LINK_ROLES);
export type LinkRole = z.infer<typeof LinkRoleSchema>;

export const CloudDocSchema = CloudDocRowSchema.extend({ kind: FileKindSchema.catch('flow'), expiresAt: z.string().nullable() });
export type CloudDoc = z.infer<typeof CloudDocSchema>;

export const CreatedInviteSchema = InviteSchema.extend({ token: z.string(), url: z.string() });
export type CreatedInvite = z.infer<typeof CreatedInviteSchema>;

export interface NewInvite {
  role: TeamRole;
  expiresInDays: number;
}

export const CreatedLinkSchema = z.object({ token: z.string(), url: z.string() });
export type CreatedLink = z.infer<typeof CreatedLinkSchema>;

export const ShareLinkSchema = z.object({
  token: z.string(),
  role: LinkRoleSchema,
  url: z.string().optional(),
  createdAt: z.string().optional(),
  expiresAt: z.string().nullish(),
  /** Only in the link of the connectors: the places it was copied for. */
  sites: ConnectorSiteSchema.array().nullish(),
});
export type ShareLink = z.infer<typeof ShareLinkSchema>;

export const OpenedLinkSchema = z.object({ docId: z.string(), role: DocRoleSchema });
export type OpenedLink = z.infer<typeof OpenedLinkSchema>;

export const ApiTokenSchema = z.object({ id: z.string(), name: z.string(), createdAt: z.string(), lastUsedAt: z.string().nullable() });
export type ApiToken = z.infer<typeof ApiTokenSchema>;

export const CreatedTokenSchema = z.object({ id: z.string(), token: z.string() });
export type CreatedToken = z.infer<typeof CreatedTokenSchema>;

export const CLOUD_EXPORTS = ['json', 'oak', 'svg'] as const;
export type CloudExport = (typeof CLOUD_EXPORTS)[number];

const JSON_ONLY: readonly CloudExport[] = ['json'];

/** What the server writes for a document of `kind`: multi-page documents have no .oak or .svg form. */
export const cloudExportsFor = (kind: FileKind | undefined): readonly CloudExport[] => (kind === 'pages' ? JSON_ONLY : CLOUD_EXPORTS);

export interface NewDoc {
  title: string;
  format: EditableFormat;
  content: JsonObject;
  teamId?: string;
}

export interface NewLink {
  role: LinkRole;
  expiresInDays?: number;
}

export class CloudError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The versions that a save would replace, when it waits for the person to agree. */
    readonly replaces?: readonly ReplacedVersion[],
  ) {
    super(message);
  }
}

/** Whether the other place took the permission away: only connecting again helps. */
export const isConnectionLost = (err: unknown): boolean => err instanceof CloudError && err.status === CONNECTION_LOST;

const ErrorBodySchema = z.object({ message: z.union([z.string(), z.array(z.string())]).optional(), error: z.string().optional() });

async function cloudFailure(res: Response): Promise<CloudError> {
  const text = await res.text();
  const json = parseJson(text);
  const body = ErrorBodySchema.safeParse(json);
  const message = body.success ? [body.data.message].flat().filter(Boolean).join('. ') || body.data.error : undefined;
  /** A proxy in front answers with a page of its own. */
  const plain = text.trimStart().startsWith('<') ? '' : text;
  return new CloudError(res.status, message || plain || res.statusText || panelTexts().api.status(res.status), FullVersionsSchema.safeParse(json).data?.replaces);
}

export async function send(path: string, method = 'GET', body?: unknown): Promise<Response> {
  const init: RequestInit = { method, credentials: 'same-origin' };
  if (body !== undefined) {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${path}`, init);
  if (!res.ok) throw await cloudFailure(res);
  return res;
}

async function read<S extends z.ZodType>(schema: S, path: string, method?: string, body?: unknown): Promise<z.infer<S>> {
  const res = await send(path, method, body);
  return schema.parse(await res.json());
}

async function run(path: string, method: string, body?: unknown): Promise<void> {
  await send(path, method, body);
}

/** What the server's event stream sends when a document list or the teams of the user changed. */
export const DOCS_CHANGED = 'docs-changed';
/** How long a stream the browser gave up on (refused, server down) waits before it opens again. */
export const EVENTS_RETRY_MS = 10_000;

/**
 * Calls `onChange` on each `docs-changed` of the user's event stream, and once more when a dropped stream comes back
 * (it may have missed some). A stream the browser gives up on opens again after EVENTS_RETRY_MS. Returns the stop.
 */
function watchDocs(onChange: () => void): () => void {
  if (typeof EventSource === 'undefined') return () => undefined;
  let source: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let opened = false;
  const connect = (): void => {
    const current = new EventSource(`${BASE}${cloudPaths.events}`);
    source = current;
    current.addEventListener(DOCS_CHANGED, onChange);
    current.addEventListener('open', () => {
      if (opened) onChange();
      opened = true;
    });
    current.addEventListener('error', () => {
      if (current.readyState !== EventSource.CLOSED || source !== current) return;
      timer = setTimeout(connect, EVENTS_RETRY_MS);
    });
  };
  connect();
  return () => {
    clearTimeout(timer);
    source?.close();
    source = undefined;
  };
}

const doc = cloudPaths.doc;
const team = cloudPaths.team;

export const cloud = {
  config: (): Promise<CloudConfig> => read(CloudConfigSchema, cloudPaths.config),

  /** The session's user, or null without a session (401). */
  async me(): Promise<CloudUser | null> {
    try {
      return await read(CloudUserSchema, cloudPaths.me);
    } catch (err) {
      if (err instanceof CloudError && err.status === 401) return null;
      throw err;
    }
  },

  loginLocal: async (name: string): Promise<void> => run(cloudPaths.authLocal, 'POST', { name }),
  loginGuest: async (name?: string): Promise<void> => run(cloudPaths.authGuest, 'POST', name ? { name } : {}),
  googleUrl: `${BASE}${cloudPaths.authGoogle}`,
  watchDocs,
  logout: async (): Promise<void> => run(cloudPaths.authLogout, 'POST'),

  /** Every document the session can open, or only those of the team `teamId`. */
  docs: (teamId?: string): Promise<CloudDoc[]> => read(CloudDocSchema.array(), teamId ? cloudPaths.docsOfTeam(teamId) : cloudPaths.docs),
  createDoc: async (input: NewDoc): Promise<string> => (await read(IdSchema, cloudPaths.docs, 'POST', input)).id,
  doc: (id: string): Promise<CloudDoc> => read(CloudDocSchema, doc(id)),
  renameDoc: async (id: string, title: string): Promise<void> => run(doc(id), 'PATCH', { title }),
  deleteDoc: async (id: string): Promise<void> => run(doc(id), 'DELETE'),
  /** The account with all that is only of it. */
  deleteAccount: async (): Promise<void> => run(cloudPaths.me, 'DELETE'),
  claimDoc: async (id: string): Promise<void> => run(cloudPaths.docClaim(id), 'POST'),
  /** Into the team `teamId`, or back to its owner's own space with null. */
  moveDoc: async (id: string, teamId: string | null): Promise<void> => run(cloudPaths.docTeam(id), 'PUT', { teamId }),

  versions: (id: string, before?: string): Promise<Version[]> => read(VersionSchema.array(), cloudPaths.versions(id, before)),
  /** `replace`: the versions of `CloudError.replaces`, once the person agrees to lose them. */
  saveVersion: (id: string, name: string, replace?: readonly ReplacedVersion[]): Promise<SavedVersion> =>
    read(SavedVersionSchema, cloudPaths.versions(id), 'POST', { name, ...(replace && { replace: replace.map((v) => v.id) }) }),
  deleteVersion: async (id: string, vid: string): Promise<void> => run(cloudPaths.version(id, vid), 'DELETE'),
  version: async (id: string, vid: string): Promise<JsonObject> => (await read(VersionContentSchema, cloudPaths.version(id, vid))).content,

  createLink: (id: string, link: NewLink): Promise<CreatedLink> => read(CreatedLinkSchema, cloudPaths.links(id), 'POST', link),
  links: (id: string): Promise<ShareLink[]> => read(ShareLinkSchema.array(), cloudPaths.links(id)),
  /** The one link of the document for the connectors, made the first time; it remembers `site`. */
  connectorLink: (id: string, site: ConnectorSite): Promise<ConnectorLink> => read(ConnectorLinkSchema, cloudPaths.connectorLink(id), 'PUT', { site }),

  /** The places where the server can act with the person's account; empty when it has no keys for any. */
  connections: (): Promise<Connection[]> => read(ConnectionSchema.array(), cloudPaths.connections),
  /** Opened in its own tab: the other place asks for the permission there. */
  connectionUrl: (provider: ConnectionProvider): string => `${BASE}${cloudPaths.connectionStart(provider)}`,
  disconnect: async (provider: ConnectionProvider): Promise<void> => run(cloudPaths.connection(provider), 'DELETE'),
  targets: (provider: ConnectionProvider, query: string): Promise<SendTarget[]> => read(SendTargetSchema.array(), cloudPaths.connectionTargets(provider, query)),
  /** Adds the diagram at the end of the page `target`; answers the link of the connectors it used. */
  sendDoc: (id: string, provider: ConnectionProvider, target: string): Promise<ConnectorLink> => read(ConnectorLinkSchema, cloudPaths.sendDoc(id), 'POST', { provider, target }),

  revokeLink: async (id: string, token: string): Promise<void> => run(cloudPaths.link(id, token), 'DELETE'),
  openLink: (token: string): Promise<OpenedLink> => read(OpenedLinkSchema, cloudPaths.openLink(token), 'POST'),

  tokens: (): Promise<ApiToken[]> => read(ApiTokenSchema.array(), cloudPaths.tokens),
  createToken: (name: string): Promise<CreatedToken> => read(CreatedTokenSchema, cloudPaths.tokens, 'POST', { name }),
  connectRequest: (code: string): Promise<ConnectRequest> => read(ConnectRequestSchema, cloudPaths.connectCode(code)),
  approveConnect: async (code: string): Promise<void> => run(cloudPaths.connectApprove(code), 'POST'),
  cancelConnect: async (code: string): Promise<void> => run(cloudPaths.connectCode(code), 'DELETE'),
  appRequest: (id: string): Promise<AppRequest> => read(AppRequestSchema, appRequestPath(id)),
  approveApp: (id: string): Promise<AppAnswer> => read(AppAnswerSchema, `${appRequestPath(id)}/approve`, 'POST'),
  refuseApp: (id: string): Promise<AppAnswer> => read(AppAnswerSchema, appRequestPath(id), 'DELETE'),
  revokeToken: async (id: string): Promise<void> => run(cloudPaths.token(id), 'DELETE'),

  teams: (): Promise<Team[]> => read(TeamSchema.array(), cloudPaths.teams),
  createTeam: (name: string): Promise<Team> => read(TeamSchema, cloudPaths.teams, 'POST', { name }),
  renameTeam: (id: string, name: string): Promise<Team> => read(TeamSchema, team(id), 'PATCH', { name }),
  deleteTeam: async (id: string): Promise<void> => run(team(id), 'DELETE'),
  members: (id: string): Promise<Member[]> => read(MemberSchema.array(), cloudPaths.teamMembers(id)),
  setMemberRole: (id: string, userId: string, role: TeamRole): Promise<Member> => read(MemberSchema, cloudPaths.teamMember(id, userId), 'PATCH', { role }),
  removeMember: async (id: string, userId: string): Promise<void> => run(cloudPaths.teamMember(id, userId), 'DELETE'),
  leaveTeam: async (id: string): Promise<void> => run(cloudPaths.teamLeave(id), 'POST'),
  invites: (id: string): Promise<Invite[]> => read(InviteSchema.array(), cloudPaths.teamInvites(id)),
  createInvite: (id: string, invite: NewInvite): Promise<CreatedInvite> => read(CreatedInviteSchema, cloudPaths.teamInvites(id), 'POST', invite),
  revokeInvite: async (id: string, inviteId: string): Promise<void> => run(cloudPaths.teamInvite(id, inviteId), 'DELETE'),
  joinTeam: (token: string): Promise<Team> => read(TeamSchema, cloudPaths.joinTeam(token), 'POST'),
};

/** The URL a share link opens: the server's own when it sent one. */
export const linkUrl = (link: ShareLink): string => link.url ?? `${location.origin}/#/s/${link.token}`;

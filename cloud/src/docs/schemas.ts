import { z } from 'zod';
import { DIAGRAM_TYPES } from 'oak-format/engine/model/diagram-types.js';
import type { Json, JsonObject } from '../../../src/sync/index.js';
import { DOC_FORMATS, ROLES, TEAM_ROLES } from '../db/schema.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { ConnectionProviderSchema, ConnectorSiteSchema, VERSIONS_PAGE } from '../../../src/cloud-api.js';

/** zod leaves `__proto__` keys out of records, so a document never stores one from a request body. */
export const JsonSchema: z.ZodType<Json> = z.lazy(() => z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(JsonSchema), z.record(z.string(), JsonSchema)]));
export const JsonObjectSchema = z.record(z.string(), JsonSchema, { error: () => cloudTexts().body.contentObject });

const Title = z.string().trim().min(1, { error: () => cloudTexts().body.titleEmpty }).max(200, { error: () => cloudTexts().body.titleTooLong });
export const NameSchema = z.string().trim().min(1, { error: () => cloudTexts().body.nameEmpty }).max(80, { error: () => cloudTexts().body.nameTooLong });

const isDiagram = (content: JsonObject): boolean => (DIAGRAM_TYPES as readonly Json[]).includes(content.type ?? null);
const isPages = (content: JsonObject): boolean => content.type === 'pages' && Array.isArray(content.pages);

/** A new document: a diagram or a pages document; only diagrams can be kept as .oak. */
export const CreateDocBody = z
  .object({ title: Title, format: z.enum(DOC_FORMATS, { error: () => cloudTexts().body.docFormat }), content: JsonObjectSchema, teamId: z.string().min(1).optional() })
  .superRefine(({ format, content }, ctx) => {
    if (!isDiagram(content) && !isPages(content)) {
      ctx.addIssue({ code: 'custom', path: ['content'], message: cloudTexts().body.contentKind(DIAGRAM_TYPES.join(', ')) });
    } else if (format === 'oak' && !isDiagram(content)) {
      ctx.addIssue({ code: 'custom', path: ['format'], message: cloudTexts().body.pagesJsonOnly });
    }
  });
export const RenameDocBody = z.object({ title: Title });
export const ExportQuery = z.object({ format: z.enum(['json', 'oak'], { error: () => cloudTexts().body.exportFormat }) });
export const VersionsQuery = z.object({
  limit: z.coerce.number().int().min(1, { error: () => cloudTexts().body.limitRange }).max(200, { error: () => cloudTexts().body.limitRange }).default(VERSIONS_PAGE),
  before: z.string().min(1).optional(),
});
export const VersionBody = z.object({
  name: z.string().trim().min(1, { error: () => cloudTexts().body.versionNameEmpty }).max(120, { error: () => cloudTexts().body.versionNameTooLong }),
  /** The versions that the person accepted to lose for this one. */
  replace: z.array(z.string()).max(200).default([]),
});
export const LinkBody = z.object({
  role: z.enum(ROLES, { error: () => cloudTexts().body.linkRole }),
  expiresInDays: z.number().int().min(1, { error: () => cloudTexts().body.expiryRange(365) }).max(365, { error: () => cloudTexts().body.expiryRange(365) }).optional(),
});
export const ConnectorLinkBody = z.object({ site: ConnectorSiteSchema });
const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
export const SendDocBody = z.object({
  provider: ConnectionProviderSchema,
  target: z.string().regex(UUID, { error: () => cloudTexts().http.badRequest }),
});
export const LocalLoginBody = z.object({ name: NameSchema });
export const GuestLoginBody = z.object({ name: NameSchema.optional() });
export const TokenBody = z.object({ name: NameSchema });
export const DocsQuery = z.object({ team: z.string().min(1, { error: () => cloudTexts().body.teamEmpty }).optional() });

const TeamRoleSchema = z.enum(TEAM_ROLES, { error: () => cloudTexts().body.teamRole });
export const MAX_INVITE_DAYS = 30;
export const TeamBody = z.object({ name: NameSchema });
export const MemberBody = z.object({ role: TeamRoleSchema });
export const InviteBody = z.object({
  role: TeamRoleSchema.default('member'),
  expiresInDays: z.number().int().min(1, { error: () => cloudTexts().body.expiryRange(MAX_INVITE_DAYS) }).max(MAX_INVITE_DAYS, { error: () => cloudTexts().body.expiryRange(MAX_INVITE_DAYS) }).default(7),
});
export const MoveDocBody = z.object({ teamId: z.string().min(1).nullable() });

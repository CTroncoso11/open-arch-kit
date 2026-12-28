import { z } from 'zod';
import { DIAGRAM_TYPES } from 'oak-format/engine/model/diagram-types.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

export { DIAGRAM_TYPES };
export const DiagramTypeSchema = z.enum(DIAGRAM_TYPES);
export type DiagramType = z.infer<typeof DiagramTypeSchema>;

export const FileKindSchema = z.enum([...DIAGRAM_TYPES, 'pages']);
export type FileKind = z.infer<typeof FileKindSchema>;

export const SourceFormatSchema = z.enum(['json', 'oak', 'mermaid', 'd2', 'structurizr', 'excalidraw']);
export type SourceFormat = z.infer<typeof SourceFormatSchema>;

export const EditableFormatSchema = z.enum(['json', 'oak']);
export type EditableFormat = z.infer<typeof EditableFormatSchema>;

export const LiveFileSchema = z.object({
  path: z.string(),
  kind: FileKindSchema,
  format: SourceFormatSchema.default('json'),
  title: z.string(),
  valid: z.boolean(),
  pages: z.number().optional(),
});
export type LiveFile = z.infer<typeof LiveFileSchema>;

export const FilesResponseSchema = z.object({ dir: z.string(), files: z.array(LiveFileSchema) });
export type FilesResponse = z.infer<typeof FilesResponseSchema>;

export const VocabSchema = z.object({
  tech: z.array(z.object({ key: z.string(), title: z.string(), category: z.string(), icon: z.string().optional(), logo: z.string().optional(), color: z.string().optional() })),
  icons: z.array(z.string()),
  enums: z.record(z.string(), z.array(z.string())),
});
export type Vocab = z.infer<typeof VocabSchema>;
export type TechEntry = Vocab['tech'][number];

export const BrandIconSchema = z.object({ slug: z.string(), title: z.string() });
export type BrandIcon = z.infer<typeof BrandIconSchema>;

export const DiagnosticSchema = z.object({
  line: z.number(),
  col: z.number(),
  endCol: z.number(),
  message: z.string(),
  path: z.string(),
});
export type Diagnostic = z.infer<typeof DiagnosticSchema>;

export const PreviewErrorSchema = z.object({ error: z.string(), errors: z.array(DiagnosticSchema).default([]) });

export const PreviewMetaSchema = z.object({
  kind: DiagramTypeSchema,
  nodes: z.number(),
  edges: z.number(),
  marks: z.enum(['points', 'cells']).optional(),
  width: z.number(),
  height: z.number(),
  /** What the drawing could not show well: a code and its text. */
  warnings: z.array(z.string()).optional(),
  /** What the drawing left out of the file, such as a style that does not exist. */
  notices: z.array(z.object({ path: z.array(z.union([z.string(), z.number()])), message: z.string() })).optional(),
});
export type PreviewMeta = z.infer<typeof PreviewMetaSchema>;

export const EXPORT_FORMATS = ['svg', 'png', 'webp', 'pdf', 'svg-animated', 'gif', 'webp-animated', 'webm', 'mp4'] as const;
export const ExportFormatSchema = z.enum(EXPORT_FORMATS);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

export const EXPORT_THEMES = ['light', 'dark', 'print'] as const;
export type ExportTheme = (typeof EXPORT_THEMES)[number];
export const EXPORT_BACKGROUNDS = ['solid', 'transparent'] as const;
export type ExportBackground = (typeof EXPORT_BACKGROUNDS)[number];
export const EXPORT_SCALES = [1, 2, 3] as const;
export type ExportScale = (typeof EXPORT_SCALES)[number];

/** The options of an export: scale, background and theme. */
export interface ExportOptions {
  scale?: ExportScale;
  background?: ExportBackground;
  theme?: ExportTheme;
}

/** Named SSE event `view`: the agent asks tabs showing `file` to fit their canvas to `ids` (all of it when empty). */
export const AgentViewEventSchema = z.object({ file: z.string(), ids: z.array(z.string()).default([]) });
export type AgentViewEvent = z.infer<typeof AgentViewEventSchema>;

export type StarterType = FileKind;

export const StarterSchema = z.custom<JsonObject>(isObject, panelTexts().api.invalidStarter);

export const ConvertTargetSchema = z.enum(['json', 'oak', 'mermaid']);
export type ConvertTarget = z.infer<typeof ConvertTargetSchema>;

export const ConvertResultSchema = z.object({ text: z.string(), losses: z.array(z.string()).default([]), from: SourceFormatSchema });
export type ConvertResult = z.infer<typeof ConvertResultSchema>;

/** `client`: the tab (PANEL_CLIENT_ID) whose PUT /api/source wrote every file of the event, when the disk still holds that text. */
/** `client`: the tab whose save this is. `entries`: the files list entries of the changed paths (a path without one left the list). */
export const ChangeEventSchema = z.object({
  files: z.array(z.string()),
  by: z.literal('agent').optional(),
  summary: z.string().optional(),
  client: z.string().optional(),
  entries: z.array(LiveFileSchema).optional(),
});
export type ChangeEvent = z.infer<typeof ChangeEventSchema>;

export const ViewportSchema = z.object({ zoom: z.number(), width: z.number(), height: z.number() }).partial();

/** What this tab shows, sent to the server so the agent (MCP canvas_state) works on the same canvas. */
export const PanelReportSchema = z.object({
  clientId: z.string(),
  file: z.string().nullable(),
  selection: z.array(z.string()),
  viewport: ViewportSchema,
  dirty: z.boolean(),
  page: z.string().nullable().optional(),
});
export type PanelReport = z.infer<typeof PanelReportSchema>;

export const PointSchema = z.object({ x: z.number(), y: z.number() });

/** Another tab (or the agent) on the live panel: who, where, and its pointer in diagram units. */
export const PresencePeerSchema = z.object({
  clientId: z.string(),
  name: z.string(),
  color: z.string(),
  file: z.string().nullable(),
  page: z.string().nullable(),
  selection: z.array(z.string()),
  cursor: PointSchema.nullable(),
  at: z.number(),
  agent: z.literal(true).optional(),
});
export type PresencePeer = z.infer<typeof PresencePeerSchema>;

/** What this tab sends to POST /api/presence. */
export type PresenceBody = Omit<PresencePeer, 'at' | 'agent'>;

export const PresenceEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('snapshot'), peers: z.array(PresencePeerSchema) }),
  z.object({ type: z.literal('update'), peer: PresencePeerSchema }),
  z.object({ type: z.literal('leave'), clientId: z.string() }),
]);
export type PresenceEvent = z.infer<typeof PresenceEventSchema>;

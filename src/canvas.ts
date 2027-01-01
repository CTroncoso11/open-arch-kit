import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { defaultDiscoveryFile } from './brand.js';
import { CanvasOpSchema } from './canvas-ops.js';
import { CommentEntrySchema } from './comments.js';

/** Where a live server announces itself; OPEN_ARCH_KIT_LIVE_FILE overrides it (tests, several users). */
export const discoveryFile = (): string => process.env.OPEN_ARCH_KIT_LIVE_FILE || defaultDiscoveryFile();

const LiveInfoSchema = z.object({ url: z.string().url(), dir: z.string(), pid: z.number().int(), startedAt: z.string() });
export type LiveInfo = z.infer<typeof LiveInfoSchema>;

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err instanceof Error && 'code' in err && err.code === 'EPERM';
  }
}

export function writeDiscovery(file: string, info: LiveInfo): void {
  writeFileSync(file, JSON.stringify(info, null, 2) + '\n', 'utf8');
}

/** The panel another process announced, or undefined when the file is missing, malformed or its process is gone. */
export function readDiscovery(file: string = discoveryFile()): LiveInfo | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
  const parsed = LiveInfoSchema.safeParse(raw);
  return parsed.success && pidAlive(parsed.data.pid) ? parsed.data : undefined;
}

/** Removes the discovery file only while it still announces this server. */
export function removeDiscovery(file: string, info: LiveInfo): void {
  const current = readDiscovery(file);
  if (current && (current.pid !== info.pid || current.url !== info.url)) return;
  try {
    unlinkSync(file);
  } catch {
    return;
  }
}

export function samePath(a: string, b: string): boolean {
  const norm = (p: string): string => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
  return norm(a) === norm(b);
}

export const ViewportSchema = z.object({ zoom: z.number(), width: z.number(), height: z.number() }).partial();

export const PanelReportSchema = z.object({
  clientId: z.string().min(1).max(100),
  file: z.string().nullable(),
  page: z.string().nullable().optional(),
  selection: z.array(z.string()).max(1000),
  viewport: ViewportSchema.default({}),
  dirty: z.boolean().default(false),
});
export type PanelReport = z.infer<typeof PanelReportSchema>;

const PanelEntrySchema = PanelReportSchema.extend({ at: z.string() });
export type PanelEntry = z.infer<typeof PanelEntrySchema>;

const PanelFileSchema = z.object({ path: z.string(), kind: z.string(), format: z.string(), title: z.string(), valid: z.boolean(), pages: z.number().int().optional() });

const SelectedElementSchema = z.object({ id: z.string(), element: z.unknown() });

export const PanelStateSchema = z.object({
  url: z.string(),
  dir: z.string(),
  pid: z.number(),
  panel: PanelEntrySchema.nullable(),
  panels: z.number().int(),
  files: z.array(PanelFileSchema),
  elements: z.array(SelectedElementSchema),
  comments: z.array(CommentEntrySchema).default([]),
  problem: z.string().optional(),
});
export type PanelState = z.infer<typeof PanelStateSchema>;

export const AgentEditBodySchema = z.object({
  file: z.string().min(1).optional(),
  ops: z.array(CanvasOpSchema).min(1).max(200),
  summary: z.string().min(1).max(200).optional(),
  /** Name of the MCP client driving the agent ("Claude Code"…): the panel shows the agent as "Agente · <client>". */
  client: z.string().min(1).max(80).optional(),
});
export const AgentEditResultSchema = z.object({
  file: z.string(),
  summary: z.string(),
  /** What each command did, as data, for an agent. A panel of another version does not send it. */
  done: z.array(z.object({ command: z.string(), ids: z.array(z.string()) })).optional(),
  detail: z.string().optional(),
  changed: z.boolean(),
  lines: z.object({ before: z.number(), after: z.number() }),
});
export type AgentEditResult = z.infer<typeof AgentEditResultSchema>;

export const AgentCommentsBodySchema = z.object({ file: z.string().min(1).optional() });
export const AgentCommentsResultSchema = z.object({ file: z.string(), comments: z.array(CommentEntrySchema) });
export type AgentCommentsResult = z.infer<typeof AgentCommentsResultSchema>;

export const AgentShotBodySchema = z.object({ file: z.string().min(1).optional(), selectionOnly: z.boolean().optional() });
export const AgentShotInfoSchema = z.object({ file: z.string(), selection: z.array(z.string()), width: z.number(), height: z.number() });
export type AgentShotInfo = z.infer<typeof AgentShotInfoSchema>;

/** SSE payload: which files changed and, for writes made through canvas_edit, who and what. */
export interface ChangeEvent {
  files: string[];
  by?: 'agent';
  summary?: string;
}

const HIGHLIGHT = '#7c3aed';
const CROP_PAD = 24;

const cssString = (s: string): string => s.replace(/["\\]/g, (c) => `\\${c}`);

const CROP_SCRIPT = `(function (ids, pad) {
  function run() {
    var old = document.getElementById('oak-crop');
    if (old) old.remove();
    var box = null;
    ids.forEach(function (id) {
      var v = CSS.escape(id);
      document.querySelectorAll('[data-id="' + v + '"],[data-path="' + v + '"]').forEach(function (el) {
        var b = el.getBoundingClientRect();
        if (!b.width && !b.height) return;
        box = box ? { l: Math.min(box.l, b.left), t: Math.min(box.t, b.top), r: Math.max(box.r, b.right), b: Math.max(box.b, b.bottom) } : { l: b.left, t: b.top, r: b.right, b: b.bottom };
      });
    });
    var sheet = document.querySelector('.oak-sheet');
    if (!box && sheet) { var s = sheet.getBoundingClientRect(); box = { l: s.left + pad, t: s.top + pad, r: s.right - pad, b: s.bottom - pad }; }
    if (!box) return;
    var left = Math.max(0, box.l + scrollX - pad), top = Math.max(0, box.t + scrollY - pad);
    var d = document.createElement('div');
    d.id = 'oak-crop';
    d.style.cssText = 'position:absolute;pointer-events:none;left:' + left + 'px;top:' + top + 'px;width:' + (box.r + scrollX + pad - left) + 'px;height:' + (box.b + scrollY + pad - top) + 'px';
    document.body.appendChild(d);
  }
  run();
  document.fonts.ready.then(run);
})`;

const selectorOf = (ref: string): string => `[data-id="${cssString(ref)}"],[data-path="${cssString(ref)}"]`;

/** Diagram page HTML with the selected elements (by data-id or data-path) outlined and, with crop, a #oak-crop box around them. */
export function highlightHtml(html: string, ids: readonly string[], crop: boolean): string {
  const glow = `drop-shadow(0 0 1.5px ${HIGHLIGHT})`;
  const style = ids.length > 0 ? `<style>${ids.map(selectorOf).join(',')}{filter:${glow} ${glow} drop-shadow(0 0 4px ${HIGHLIGHT})}</style>` : '';
  const script = crop ? `<script>${CROP_SCRIPT}(${JSON.stringify(ids).replace(/</g, '\\u003c')}, ${CROP_PAD});</script>` : '';
  // By a function: in a text, `$$` and `$'` of an id would mean something else.
  return html.replace('</head>', () => `${style}</head>`).replace('</body>', () => `${script}</body>`);
}

import { resolve } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { AgentShotInfoSchema, samePath } from '../canvas.js';
import { CanvasOpSchema } from '../canvas-ops.js';
import { REF_HELP } from '../commands/index.js';
import { isErrno } from '../live-http.js';
import { startLive, type LiveServer } from '../live.js';
import { openUrl } from '../net.js';
import { EXPLAIN_REF_HELP, explainRef } from './explain-ref.js';
import { discoveredPanel, panelCall, panelData, panelState, session } from './panel.js';
import { attempt, ok, parseJsonText } from './result.js';
import { TargetShape, editData, editTarget, readTarget } from './target.js';
import { FEW_TOOLS, type ToolMode } from './tool-mode.js';
import { PageArg } from './tools-commands.js';

/** Starts the panel on `port`, or on a free one when that port is taken; any other failure is reported. */
const startPanel = (dir: string, port: number): Promise<LiveServer> =>
  startLive({ dir, port }).catch((err: unknown) => (isErrno(err, 'EADDRINUSE') ? startLive({ dir, port: 0 }) : Promise.reject(err)));

/** The tools of the panel of this computer. */
function registerPanelTools(server: McpServer): void {
  server.registerTool(
    'live_preview',
    {
      title: 'Live panel',
      description:
        'Opens (or reuses) a local web panel that watches a folder of diagrams (.json, .oak, .mmd, .d2, .dsl) and redraws the diagrams each time a file is saved. Opens a tab in the browser of the person: use it only if they ask to see the panel or the changes live. Returns the url, the watched dir, and reused: true when the panel was already open.',
      inputSchema: {
        dir: z.string().optional().describe('Folder to watch (absolute). Default: working folder of the process.'),
        open: z.boolean().optional().describe('Open the browser (default true).'),
        port: z.number().int().min(1024).max(65535).optional(),
      },
    },
    (args) =>
      attempt(async () => {
        const dir = resolve(args.dir ?? process.cwd());
        if (session.live && !samePath(session.live.dir, dir)) {
          await session.live.close();
          session.live = undefined;
        }
        const running = session.live ? undefined : await discoveredPanel();
        const panel =
          running && samePath(running.dir, dir) ? running : (session.live ??= await startPanel(dir, args.port ?? 4800));
        if (args.open ?? true) openUrl(panel.url);
        return ok({ url: panel.url, dir: panel.dir, reused: panel === running });
      }),
  );

  server.registerTool(
    'canvas_state',
    {
      title: 'Canvas state',
      description:
        'What the person sees in the live panel: url, folder (dir), open file (and its page), selected elements (selection, with their JSON), the comments of the file (unresolved first) and the list of files. unsaved: true means that the panel has changes that are not saved. Use it before editing to know what to work on ("this", "the selected one").',
      inputSchema: {},
    },
    () => attempt(async () => ok(panelData(await panelState()))),
  );

  server.registerTool(
    'canvas_screenshot',
    {
      title: 'Canvas screenshot',
      description:
        'PNG of the diagram open in the panel (or of file), drawn from the saved file, with the selected elements highlighted in orange (selection gives their ids). With selectionOnly it crops to the selection.',
      inputSchema: {
        file: TargetShape.file,
        selectionOnly: z.boolean().optional().describe('Crop the image to the selected elements (default false).'),
      },
    },
    (args) =>
      attempt(async () => {
        const res = await panelCall('api/agent/screenshot', { file: args.file, selectionOnly: args.selectionOnly });
        const { file, width, height, selection } = AgentShotInfoSchema.parse(parseJsonText(decodeURIComponent(res.headers.get('x-oak-shot') ?? '')));
        const png = Buffer.from(await res.arrayBuffer());
        return ok({ file, width, height, ...(selection.length > 0 ? { selection } : {}) }, png);
      }),
  );

  server.registerTool(
    'fit_view',
    {
      title: 'Fit the view',
      description: 'Fits the canvas of the panel: the whole diagram, or with ids only those elements. Only changes the view of the person, not the file.',
      inputSchema: {
        file: TargetShape.file,
        ids: z.array(z.string().min(1)).optional().describe('Elements to fit (default: the whole diagram).'),
      },
    },
    (args) =>
      attempt(async () => {
        await panelCall('api/agent/view', { file: args.file, ids: args.ids });
        return ok({ fitted: args.ids && args.ids.length > 0 ? args.ids : 'all' });
      }),
  );
}

/** With an online editor, the agent gets no way to open a panel on this computer. */
export function registerCanvasTools(server: McpServer, { isOnline, hasAll }: ToolMode = FEW_TOOLS): void {
  if (!isOnline) registerPanelTools(server);

  server.registerTool(
    'canvas_edit',
    {
      title: 'Edit on the canvas',
      description:
        `${isOnline ? 'Changes a .json or .oak file of this computer (path) with a list of operations, validates it and saves it. The diagrams of the person are changed with cloud_edit_doc. ' : 'Changes the diagram open in the panel (or file) with a list of operations, validates it and saves it; the panel shows it at once as a single step that the person can undo. With path it works on the file without a panel. '}` +
        `Use commands of the editor, {op: "command", name, args, page?}: add_node, connect, set_text, set_fields, style, move, delete, reparent, order, animation_edit, page_add, start_thread, reply_comment… ${hasAll ? 'Each one is also a tool.' : 'command_help lists them and gives their arguments.'} For example {op: "command", name: "style", args: {ids: ["api"], fill: "#ffeeaa"}}; a connection is "a->b" and takes line: "dashed" and color. ` +
        'Put several in one call: all of them go in or none. The raw ops set {id, fields} (null deletes), add {to, item, index?}, delete {ids}, move {id, x, y} and replace {text} are the last resort. If the result has errors it is not saved, and all of them are given. ' +
        'id takes the id of the element, a path like "edges.2" or "." for the root. Only .json and .oak; convert .mmd/.d2/.dsl files first. ' +
        'Returns file, changed, done (what each command touched) and lines; changed: false means that the file already was like that.',
      inputSchema: { ...TargetShape, ops: z.array(CanvasOpSchema).min(1).describe('Operations, in order.') },
    },
    (args) => attempt(async () => ok(editData(await editTarget(args, args.ops)))),
  );

  server.registerTool(
    'explain_element',
    {
      title: 'Explain an element',
      description:
        'What an element of the diagram is: kind, label, technology (tech) and icon, in which zone/lane/group it is (container, outermost first), its connections in and out with labels, which style each value of its look comes from, the steps and the actions of the animation that use it, the comments on it and the stored references (source in the code, evidence file:line, notes, links). Also explains the whole animation, and a style, color, animation, packet or own icon of the file: what it says, on which line and what uses it (see id).',
      inputSchema: { ...TargetShape, page: PageArg, id: z.string().min(1).describe(`Element: ${REF_HELP}. Also ${EXPLAIN_REF_HELP}.`) },
    },
    (args) =>
      attempt(async () => {
        const read = await readTarget(args);
        return ok({ file: read.name, ...(await explainRef(read, args.page ?? read.page, args.id)) });
      }),
  );
}

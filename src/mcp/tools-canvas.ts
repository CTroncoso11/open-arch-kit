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
import { describePanel, discoveredPanel, panelCall, panelState, session } from './panel.js';
import { attempt, ok, parseJsonText } from './result.js';
import { TargetShape, editMessage, editTarget, readTarget } from './target.js';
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
      title: 'Panel en vivo',
      description:
        'Abre (o reutiliza) un panel web local que vigila una carpeta de diagramas (.json, .oak, .mmd, .d2, .dsl) y redibuja los diagramas cada vez que se guarda un archivo. Abre una pestaña en el navegador de la persona: úsalo solo si pide ver el panel o los cambios en vivo.',
      inputSchema: {
        dir: z.string().optional().describe('Carpeta a vigilar (absoluta). Default: carpeta de trabajo del proceso.'),
        open: z.boolean().optional().describe('Abrir el navegador (default true).'),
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
        const reused = panel === running ? ' (ya estaba abierto)' : '';
        return ok(`Panel en vivo: ${panel.url}${reused}\nVigilando: ${panel.dir}\nCada diagrama guardado en esa carpeta se redibuja solo.`);
      }),
  );

  server.registerTool(
    'canvas_state',
    {
      title: 'Estado del lienzo',
      description:
        'Lo que la persona ve en el panel en vivo: URL, carpeta, archivo abierto (y su página), elementos seleccionados (con su JSON), los comentarios del archivo (sin resolver primero) y la lista de archivos. Úsalo antes de editar para saber sobre qué trabajar ("esto", "lo seleccionado").',
      inputSchema: {},
    },
    () => attempt(async () => ok(describePanel(await panelState()))),
  );

  server.registerTool(
    'canvas_screenshot',
    {
      title: 'Captura del lienzo',
      description:
        'PNG del diagrama abierto en el panel (o de file), dibujado desde el archivo guardado, con los elementos seleccionados resaltados en naranja. Con selectionOnly recorta a la selección.',
      inputSchema: {
        file: TargetShape.file,
        selectionOnly: z.boolean().optional().describe('Recorta la imagen a los elementos seleccionados (default false).'),
      },
    },
    (args) =>
      attempt(async () => {
        const res = await panelCall('api/agent/screenshot', { file: args.file, selectionOnly: args.selectionOnly });
        const info = AgentShotInfoSchema.parse(parseJsonText(decodeURIComponent(res.headers.get('x-oak-shot') ?? '')));
        const png = Buffer.from(await res.arrayBuffer());
        const marked = info.selection.length > 0 ? ` · resaltado: ${info.selection.join(', ')}` : '';
        return ok(`${info.file} · ${info.width}×${info.height} px${marked}`, png);
      }),
  );

  server.registerTool(
    'fit_view',
    {
      title: 'Encuadrar la vista',
      description: 'Encuadra el lienzo del panel: todo el diagrama, o con ids solo esos elementos. Solo cambia la vista de la persona, no el archivo.',
      inputSchema: {
        file: TargetShape.file,
        ids: z.array(z.string().min(1)).optional().describe('Elementos a encuadrar (default: todo el diagrama).'),
      },
    },
    (args) =>
      attempt(async () => {
        await panelCall('api/agent/view', { file: args.file, ids: args.ids });
        return ok(`Vista ajustada en el panel${args.ids && args.ids.length > 0 ? ` a ${args.ids.join(', ')}` : ' a todo el diagrama'}.`);
      }),
  );
}

/** With an online editor, the agent gets no way to open a panel on this computer. */
export function registerCanvasTools(server: McpServer, { isOnline, hasAll }: ToolMode = FEW_TOOLS): void {
  if (!isOnline) registerPanelTools(server);

  server.registerTool(
    'canvas_edit',
    {
      title: 'Editar en el lienzo',
      description:
        `${isOnline ? 'Cambia un archivo .json o .oak de este equipo (path) con una lista de operaciones, lo valida y lo guarda. Los diagramas de la persona se cambian con cloud_edit_doc. ' : 'Cambia el diagrama abierto en el panel (o file) con una lista de operaciones, lo valida y lo guarda; el panel lo muestra al instante como un solo paso que la persona puede deshacer. Con path trabaja sobre el archivo sin panel. '}` +
        `Usa comandos del editor, {op: "command", name, args, page?}: add_node, connect, set_text, set_fields, style, move, delete, reparent, order, animation_edit, page_add, start_thread, reply_comment… ${hasAll ? 'Cada uno también es una tool.' : 'command_help los lista y da sus argumentos.'} ` +
        'Van varios en una llamada y entran todos o ninguno. Las ops crudas set {id, fields} (null borra), add {to, item, index?}, delete {ids}, move {id, x, y} y replace {text} son el último recurso. Si el resultado tiene errores no se guarda, y los dice todos. ' +
        'id acepta el id del elemento, una ruta como "edges.2" o "." para la raíz. Solo .json y .oak; los .mmd/.d2/.dsl hay que convertirlos antes.',
      inputSchema: { ...TargetShape, ops: z.array(CanvasOpSchema).min(1).describe('Operaciones, en orden.') },
    },
    (args) => attempt(async () => ok(editMessage(args, await editTarget(args, args.ops)))),
  );

  server.registerTool(
    'explain_element',
    {
      title: 'Explicar un elemento',
      description:
        'Qué es un elemento del diagrama: tipo, etiqueta, tecnología e ícono, en qué zona/carril/grupo está, sus conexiones de entrada y salida con etiquetas, de qué estilo viene cada valor de su aspecto, los pasos y las acciones de la animación que lo usan, los comentarios sobre él y las referencias guardadas (source de código, evidencia file:line, notas, enlaces). También explica la animación entera, y un estilo, color, animación, paquete o icono propio del archivo: qué dice, en qué línea y quién lo usa (ver id).',
      inputSchema: { ...TargetShape, page: PageArg, id: z.string().min(1).describe(`Elemento: ${REF_HELP}. También ${EXPLAIN_REF_HELP}.`) },
    },
    (args) =>
      attempt(async () => {
        const read = await readTarget(args);
        return ok(`${read.name}\n${await explainRef(read, args.page ?? read.page, args.id)}`);
      }),
  );
}

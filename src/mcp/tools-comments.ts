import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { describeComments, listComments } from '../comments.js';
import { attempt, ok } from './result.js';
import { TargetShape, readTarget } from './target.js';

export function registerCommentTools(server: McpServer): void {
  server.registerTool(
    'list_comments',
    {
      title: 'Comentarios del lienzo',
      description:
        'Los comentarios (hilos) del diagrama abierto en el panel (o file, o path sin panel), con su elemento ("sobre api") o su punto, autor, fecha y respuestas; los sin resolver primero. En documentos de páginas indica la página. Los comandos reply_comment, start_thread y resolve_thread responden, abren y cierran uno (corren en canvas_edit; el id del hilo sale de esta lista).',
      inputSchema: { ...TargetShape, unresolved: z.boolean().optional().describe('Solo los que siguen abiertos (default false).') },
    },
    (args) =>
      attempt(async () => {
        const read = await readTarget(args);
        const all = listComments(read.data);
        return ok(`${read.name}\n${describeComments(args.unresolved ? all.filter((e) => !e.comment.resolved) : all)}`);
      }),
  );
}

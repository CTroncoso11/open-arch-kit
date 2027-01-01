import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { listComments } from '../comments.js';
import { commentData } from './comment-data.js';
import { attempt, ok } from './result.js';
import { TargetShape, readTarget } from './target.js';

export function registerCommentTools(server: McpServer): void {
  server.registerTool(
    'list_comments',
    {
      title: 'Canvas comments',
      description:
        'The comments (threads) of the diagram open in the panel (or of file, or of path without a panel), each with its element (on) or its point (x, y), author (by), date (at), text and replies; the unresolved ones first. In a pages document each one gives its page. The commands reply_comment, start_thread and resolve_thread answer, open and close one (they run in canvas_edit; the id of the thread comes from this list).',
      inputSchema: { ...TargetShape, unresolved: z.boolean().optional().describe('Only the ones that are still open (default false).') },
    },
    (args) =>
      attempt(async () => {
        const read = await readTarget(args);
        const all = listComments(read.data);
        const chosen = args.unresolved ? all.filter((entry) => !entry.comment.resolved) : all;
        return ok({ file: read.name, comments: chosen.map(commentData) });
      }),
  );
}

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { noFileRefs } from '../diagram-ref.js';
import { READS } from './annotations.js';
import { checkDoc } from './document.js';
import { attempt, lostIn, ok } from './result.js';
import { InlineSource, SpecSource, source } from './source.js';

/** What the tools say of a checked document. */
export const checkedFacts = ({ type, title, plays }: Awaited<ReturnType<typeof checkDoc>>) => ({ type, title, plays });

/** Without files, a diagram comes only inside the call and may not name a file. */
export function registerValidateTool(server: McpServer, hasFiles = true): void {
  server.registerTool(
    'validate',
    {
      title: 'Validate spec',
      description:
        'Validates a diagram (or a pages document) without saving it. With errors it returns each one with its line, its field and how to fix it. When it is sound it returns {valid: true, type, title?, plays?, lost?}; plays is there for a diagram that moves: {preset?, steps, totalMs?, loop?, continuous?, scenarios?, taps?}, with totalMs the time of one round; continuous: true means something always moves, without steps or cases.',
      inputSchema: hasFiles ? SpecSource : InlineSource,
      annotations: READS,
    },
    (args) =>
      attempt(async () => {
        const src = source(args);
        const checked = await checkDoc(src, hasFiles ? src.baseDir : noFileRefs);
        return ok({ valid: true, ...checkedFacts(checked), ...lostIn(src.losses) });
      }),
  );
}

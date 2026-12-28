import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { noFileRefs } from '../diagram-ref.js';
import { READS } from './annotations.js';
import { checkDoc, describeChecked } from './document.js';
import { attempt, lossNote, ok } from './result.js';
import { InlineSource, SpecSource, source } from './source.js';

/** Without files, a diagram comes only inside the call and may not name a file. */
export function registerValidateTool(server: McpServer, hasFiles = true): void {
  server.registerTool(
    'validate',
    {
      title: 'Validar spec',
      description:
        'Valida un diagrama (o un documento de páginas) sin guardarlo. Con errores devuelve cada uno con su línea, su campo y cómo arreglarlo; si está bien y se mueve, dice qué animación tiene y cuánto dura.',
      inputSchema: hasFiles ? SpecSource : InlineSource,
      annotations: READS,
    },
    (args) =>
      attempt(async () => {
        const src = source(args);
        return ok(`OK · ${describeChecked(await checkDoc(src, hasFiles ? src.baseDir : noFileRefs))}${lossNote(src.losses)}`);
      }),
  );
}

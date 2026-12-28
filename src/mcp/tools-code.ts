import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { exportDiagram } from '../api.js';
import { checkDrift, mapRepo } from '../map.js';
import { slug } from 'oak-format/engine/names.js';
import { DRAW_LANGS } from 'oak-format/engine/model/kinds.js';
import { attempt, ok } from './result.js';

const Scan = {
  dir: z.string().describe('Ruta absoluta de la carpeta del repositorio.'),
  depth: z.enum(['packages', 'modules']).optional().describe('modules (default): un nodo por carpeta de src/ · packages: un nodo por paquete.'),
  maxFiles: z.number().int().positive().optional().describe('Máximo de archivos a leer (default 4000).'),
};

export function registerCodeTools(server: McpServer): void {
  server.registerTool(
    'discover_architecture',
    {
      title: 'Mapa del código',
      description:
        'Lee un repositorio y arma su diagrama de arquitectura: paquetes y módulos, dependencias entre ellos y servicios que usa (bases de datos, colas, caché). Cada conexión trae las líneas de código que la prueban (file:line). Con outPath guarda el .json o .oak; dibújalo después con render_diagram. Revisa el resultado antes de guardarlo en el repo.',
      inputSchema: {
        ...Scan,
        outPath: z.string().optional().describe('Ruta absoluta .json o .oak donde guardar el diagrama (opcional).'),
        lang: z.enum(DRAW_LANGS).optional().describe('Idioma de los textos del mapa: es (default) o en.'),
        preview: z.boolean().optional().describe('Adjunta el PNG del mapa (default true).'),
      },
    },
    (args) =>
      attempt(async () => {
        const res = await mapRepo(args.dir, { depth: args.depth, maxFiles: args.maxFiles, outPath: args.outPath, lang: args.lang });
        const saved = args.outPath ? `Guardado en ${args.outPath}\n\n` : '';
        if (args.preview === false) return ok(`${saved}${res.summary}\n\n${res.text}`);
        const img = await exportDiagram(res.spec, join(tmpdir(), 'open-arch-kit-map'), slug(res.discovery.name), ['png']);
        return ok(`${saved}${res.summary}\n\n${res.text}`, img.png);
      }),
  );

  server.registerTool(
    'drift_report',
    {
      title: 'Diferencias con el código',
      description:
        'Compara un diagrama de arquitectura (.json o .oak, hecho con discover_architecture) con el código actual: partes nuevas, partes que ya no existen, tecnología cambiada y conexiones nuevas o perdidas, con su evidencia file:line. Los nodos sin "source" (agregados a mano) no se comparan. Con write: true actualiza el diagrama y conserva posiciones, títulos y nodos manuales.',
      inputSchema: {
        ...Scan,
        diagram: z.string().describe('Ruta absoluta del diagrama .json o .oak.'),
        write: z.boolean().optional().describe('Actualiza el diagrama para que coincida con el código (default false).'),
      },
    },
    (args) =>
      attempt(async () => {
        const res = await checkDrift(args.dir, args.diagram, { depth: args.depth, maxFiles: args.maxFiles, write: args.write });
        const updated = res.updated ? `\n\nDiagrama actualizado: ${res.updated}` : '';
        return ok(`${res.summary}${updated}`);
      }),
  );
}

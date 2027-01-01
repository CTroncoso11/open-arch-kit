import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { exportDiagram } from '../api.js';
import { visibleParts } from '../discover/emit.js';
import type { DriftReport } from '../discover/drift.js';
import { evidenceRef, type Discovery, type Evidence } from '../discover/model.js';
import { checkDrift, mapRepo } from '../map.js';
import { slug } from 'oak-format/engine/names.js';
import { DRAW_LANGS } from 'oak-format/engine/model/kinds.js';
import { attempt, ok, warningsOf, type Data } from './result.js';

const Scan = {
  dir: z.string().describe('Absolute path of the repository folder.'),
  depth: z.enum(['packages', 'modules']).optional().describe('modules (default): one node per folder of src/ · packages: one node per package.'),
  maxFiles: z.number().int().positive().optional().describe('Maximum files to read (default 4000).'),
};

/** The counts of a map; the parts and their evidence are in the text of the diagram. */
function mapFacts(found: Discovery): Data {
  const kinds: Record<string, number> = {};
  for (const { kind } of found.parts) kinds[kind] = (kinds[kind] ?? 0) + 1;
  const hidden = found.parts.length - visibleParts(found).length;
  return {
    name: found.name,
    parts: found.parts.length,
    kinds,
    connections: found.links.length,
    filesRead: found.scanned,
    ...(hidden > 0 ? { hiddenUnlinked: hidden } : {}),
    ...(found.truncated ? { truncated: true } : {}),
  };
}

const proof = ([first]: readonly Evidence[]): { evidence?: string } => (first ? { evidence: evidenceRef(first) } : {});

const driftFacts = ({ clean, missing, gone, changed, newLinks, goneLinks }: DriftReport): Data => ({
  clean,
  missing: missing.map(({ source, title, evidence }) => ({ source, title, ...proof(evidence) })),
  gone,
  changed,
  newLinks: newLinks.map(({ from, to, label, evidence }) => ({ from, to, label, ...proof(evidence) })),
  goneLinks,
});

export function registerCodeTools(server: McpServer): void {
  server.registerTool(
    'discover_architecture',
    {
      title: 'Code map',
      description:
        'Reads a repository and builds its architecture diagram: packages and modules, the dependencies between them and the services it uses (databases, queues, cache). Each connection carries the lines of code that prove it (file:line). Returns {file?, name, parts, kinds, connections, filesRead, hiddenUnlinked?, truncated?, text}; text is the diagram. With outPath it saves the .json or .oak; draw it later with render_diagram. Review the result before you save it in the repo. hiddenUnlinked: parts without connections left out so that the diagram reads better. truncated: the file limit was reached and the map may be incomplete (use maxFiles to read more).',
      inputSchema: {
        ...Scan,
        outPath: z.string().optional().describe('Absolute .json or .oak path where the diagram is saved (optional).'),
        lang: z.enum(DRAW_LANGS).optional().describe('Language of the texts in the map: es (default) or en.'),
        preview: z.boolean().optional().describe('Attaches the PNG of the map (default true).'),
      },
    },
    (args) =>
      attempt(async () => {
        const res = await mapRepo(args.dir, { depth: args.depth, maxFiles: args.maxFiles, outPath: args.outPath, lang: args.lang });
        const data = { file: args.outPath || undefined, ...mapFacts(res.discovery), text: res.text };
        if (args.preview === false) return ok(data);
        const img = await exportDiagram(res.spec, join(tmpdir(), 'open-arch-kit-map'), slug(res.discovery.name), ['png']);
        return ok(data, img.png);
      }),
  );

  server.registerTool(
    'drift_report',
    {
      title: 'Differences with the code',
      description:
        'Compares an architecture diagram (.json or .oak, made with discover_architecture) with the current code: new parts, parts that no longer exist, changed technology, and new or lost connections, with their file:line evidence. Nodes without "source" (added by hand) are not compared. With write: true it updates the diagram and keeps positions, titles and manual nodes. Returns {file, clean, missing: parts of the code not in the diagram, gone, changed: [{id, source, diagram?, code?}] (technology in each; absent means none), newLinks, goneLinks, updated?, warnings?}.',
      inputSchema: {
        ...Scan,
        diagram: z.string().describe('Absolute path of the .json or .oak diagram.'),
        write: z.boolean().optional().describe('Updates the diagram to match the code (default false).'),
      },
    },
    (args) =>
      attempt(async () => {
        const res = await checkDrift(args.dir, args.diagram, { depth: args.depth, maxFiles: args.maxFiles, write: args.write });
        return ok({ file: args.diagram, ...driftFacts(res.report), updated: res.updated, ...warningsOf([], res.warnings) });
      }),
  );
}

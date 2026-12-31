import { writeFileSync } from 'node:fs';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { LONGEST_TIMEOUT_S } from '../cli-args.js';
import { SqlDialectSchema } from '../convert/to-sql/dialects.js';
import { introspectDatabase, type DbSource } from '../db-introspect.js';
import { catalogReport, databaseName, diagramText, introspectionSummary } from '../discover/describe-db.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { foundFormat } from '../write-source.js';
import { attempt, ok } from './result.js';

export function registerDbTools(server: McpServer): void {
  server.registerTool(
    'discover_database',
    {
      title: 'Database to ER diagram',
      description:
        'Reads only the metadata (tables, columns, keys and relations; never the data in the tables) of PostgreSQL, MySQL, MariaDB, SQL Server or SQLite and returns an entity-relationship diagram as .oak text. For a remote database set urlEnv to the NAME of the environment variable that holds the connection URL: the password stays in the environment variable and is never shown, saved or sent to the model. There is no url argument. For SQLite set sqlitePath. With full it also reads indexes, views, stored procedures and functions, checks, triggers and column details, and returns them as a text report before the diagram. With outPath it saves the diagram: as .oak or as JSON, by the name of the file.',
      inputSchema: {
        urlEnv: z.string().min(1).optional().describe('Name of the environment variable that holds the connection URL (never the URL with the password).'),
        sqlitePath: z.string().min(1).optional().describe('Path of the SQLite file.'),
        dialect: SqlDialectSchema.optional().describe('Database engine: postgres, mysql, mariadb, sqlite or sqlserver. Inferred when missing.'),
        schemas: z.array(z.string()).optional().describe('Schemas to include (the main schema by default).'),
        tables: z.array(z.string()).optional().describe('Tables to include (all by default).'),
        full: z.boolean().optional().describe('Also read and draw indexes, views, stored procedures and functions, checks, triggers and column details (off by default).'),
        timeoutSeconds: z.number().min(1).max(LONGEST_TIMEOUT_S).optional().describe('How long to wait for the database in all, in seconds (15 by default). Raise it for a big or slow one.'),
        outPath: z.string().optional().describe('Absolute .oak or .json path where the diagram is saved (optional).'),
      },
    },
    (args) =>
      attempt(async () => {
        const source: DbSource = {
          ...(args.urlEnv !== undefined && { urlEnv: args.urlEnv }),
          ...(args.sqlitePath !== undefined && { sqlitePath: args.sqlitePath }),
          ...(args.dialect !== undefined && { dialect: args.dialect }),
          ...(args.schemas !== undefined && { schemas: args.schemas }),
          ...(args.tables !== undefined && { tables: args.tables }),
          ...(args.full !== undefined && { full: args.full }),
        };
        const res = await introspectDatabase(source, { name: databaseName(source), ...(args.timeoutSeconds !== undefined && { timeoutMs: args.timeoutSeconds * 1000 }) });
        const text = diagramText(res.diagram, args.outPath === undefined ? 'oak' : foundFormat(args.outPath));
        const texts = serverTexts().database;
        if (args.outPath !== undefined) writeFileSync(args.outPath, text, 'utf8');
        const saved = args.outPath !== undefined ? `${texts.savedTo(args.outPath)}\n\n` : '';
        const warnings = res.warnings.length > 0 ? `\n${texts.warningsTitle}\n${res.warnings.map((warning) => `- ${warning}`).join('\n')}` : '';
        const report = source.full ? `\n\n${catalogReport(res.catalog)}` : '';
        return ok(`${saved}${introspectionSummary(res)}${warnings}${report}\n\n${text}`);
      }),
  );
}

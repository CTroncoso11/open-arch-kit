import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { libraryLicences, OWN_NOTICE } from '../../web/build/notices.ts';
import { INSTALLED } from './installed.js';

const compiled = process.env.OAK_COMPILED;
const out = process.env.OAK_BUNDLE;
if (!compiled || !out || !existsSync(compiled)) throw new Error('Run it with `npm run package`.');

/**
 * One start reads a few files and not the thousands of our libraries: an agent waits little for its MCP server.
 * Everything but the two commands goes in chunks/, two folders under the package like the modules that look for its files.
 */
export default {
  input: { cli: join(compiled, 'cli.js'), mcp: join(compiled, 'mcp.js'), 'chunks/scan-worker': join(compiled, 'discover', 'scan-worker.js') },
  platform: 'node',
  // jsonc-parser has a CommonJS build with computed requires that a bundle cannot follow.
  resolve: { mainFields: ['module', 'main'] },
  external: [...INSTALLED.map((name) => new RegExp(`^${name}(/|$)`)), 'pg-native', 'pg-cloudflare'],
  plugins: [libraryLicences().write],
  output: {
    dir: out,
    format: 'esm',
    postBanner: OWN_NOTICE,
    entryFileNames: '[name].js',
    chunkFileNames: 'chunks/[name]-[hash].js',
    codeSplitting: {
      groups: [
        { name: 'platform', test: /[\\/]platform[\\/]|[\\/]discover[\\/]parse[\\/]engine/ },
      ],
    },
  },
};

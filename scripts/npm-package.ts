/**
 * Builds the npm package in out/npm, apart from the repository and from dist/: only what a user needs to run it.
 * The package.json of the repository stays private, so `npm publish` works only on that folder.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { writeLostBodies } from '../src/test-utils/engine-bodies.js';
import { ENGINE_ASSETS, ENGINE_LIB } from '../src/test-utils/engine-package.js';
import { thirdPartyNotices } from '../web/build/notices.js';
import { exampleFile } from './browser-lab.js';
import { INSTALLED } from './npm/installed.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = join(ROOT, 'out', 'npm');

/** The name in the MCP Registry, which looks for it in the npm package. The site proves that the domain is ours. */
const MCP_NAME = 'dev.openarchkit/open-arch-kit';
const SITE = 'https://openarchkit.dev';
const REPOSITORY = 'https://github.com/CTroncoso11/open-arch-kit';

/** It goes inside our package, without its native builds: as a normal dependency, npm would install the one of each computer. */
const RUST_ELK = '@openedges/elk-layout';
const RUST_ELK_FILES = ['js/load-wasm.js', 'js/wasm-stack-guard.js', 'dist/wasm-node', 'LICENSE.md', 'NOTICE'];

const RustElkSchema = z.object({ name: z.string(), version: z.string(), description: z.string(), license: z.string(), repository: z.unknown(), homepage: z.string(), engines: z.unknown() });
const PackageSchema = z.object({
  name: z.string(),
  version: z.string(),
  type: z.literal('module'),
  bin: z.record(z.string(), z.string()),
  dependencies: z.record(z.string(), z.string()),
});

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file: string, value: unknown): void => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

function run(tool: string, args: string[], cwd: string): void {
  const { status } = spawnSync(process.execPath, [join(cwd, 'node_modules', ...tool.split('/')), ...args], { cwd, stdio: 'inherit' });
  if (status !== 0) throw new Error(`${tool} failed (${status ?? 'no exit code'})`);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const compiled = join(ROOT, 'node_modules', '.oak-npm');
rmSync(compiled, { recursive: true, force: true });
run('typescript/bin/tsc', ['--outDir', compiled], ROOT);
process.env.OAK_COMPILED = compiled;
process.env.OAK_BUNDLE = join(OUT, 'dist');
process.env.OAK_PANEL_ONLY = '1';
run('rolldown/bin/cli.mjs', ['-c', join(ROOT, 'scripts', 'npm', 'rolldown.config.mjs')], join(ROOT, 'web'));
run('vite/bin/vite.js', ['build', '--outDir', join(OUT, 'dist', 'web'), '--emptyOutDir', '--logLevel', 'warn'], join(ROOT, 'web'));
// The panel of the package is read from the same computer: a smaller copy to download would only make the package bigger.
for (const copy of globSync(join(OUT, 'dist', 'web', '**', '*.wasm.br'))) rmSync(copy);

for (const assets of [ENGINE_ASSETS, join(ROOT, 'assets')]) cpSync(assets, join(OUT, 'assets'), { recursive: true });
writeLostBodies(join(OUT, 'assets', 'icons'));
for (const doc of ['GUIDE.md', 'DSL.md']) cpSync(join(ROOT, 'docs', doc), join(OUT, 'docs', doc));
for (const [example] of readFileSync(join(ROOT, 'docs', 'DSL.md'), 'utf8').matchAll(/\bexamples\/[\w-]+\.oak/g)) cpSync(exampleFile(basename(example)), join(OUT, example));
cpSync(join(ROOT, 'scripts', 'npm', 'README.md'), join(OUT, 'README.md'));
cpSync(join(ROOT, 'LICENSE.md'), join(OUT, 'LICENSE.md'));
cpSync(join(ENGINE_LIB, 'notices'), join(OUT, 'notices'), { recursive: true });
writeFileSync(join(OUT, 'THIRD_PARTY.md'), thirdPartyNotices());

const rustElk = { from: join(ROOT, 'node_modules', RUST_ELK), to: join(OUT, 'node_modules', RUST_ELK) };
for (const part of RUST_ELK_FILES) cpSync(join(rustElk.from, part), join(rustElk.to, part), { recursive: true });
writeJson(join(rustElk.to, 'package.json'), RustElkSchema.parse(readJson(join(rustElk.from, 'package.json'))));

const { name, version, type, bin, dependencies } = PackageSchema.parse(readJson(join(ROOT, 'package.json')));
const published = {
  name,
  version,
  mcpName: MCP_NAME,
  description: 'Map your code and your databases into diagrams, and edit them with your AI agent, as text or on the canvas. 13 diagram types, animated scenes, effects and shareable styles. MCP server, live editor and command line.',
  keywords: ['mcp', 'mcp-server', 'diagram', 'diagrams-as-code', 'diagram-editor', 'architecture', 'erd', 'database-schema', 'animation', 'flowchart', 'sequence-diagram', 'uml', 'ai-agent', 'claude'],
  homepage: SITE,
  repository: { type: 'git', url: `git+${REPOSITORY}.git` },
  bugs: `${REPOSITORY}/issues`,
  author: `Cristian Troncoso (${SITE})`,
  license: 'SEE LICENSE IN LICENSE.md',
  type,
  bin,
  engines: { node: '>=22' },
  dependencies: Object.fromEntries(Object.entries(dependencies).filter(([name]) => INSTALLED.includes(name))),
  bundleDependencies: [RUST_ELK],
};
writeJson(join(OUT, 'package.json'), published);
writeJson(join(ROOT, 'out', 'server.json'), {
  $schema: 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
  name: MCP_NAME,
  title: 'Oak: diagrams that you and your AI agent draw together',
  description: "13 diagram types from your code, databases or text, with animation, effects and your brand's style.",
  websiteUrl: SITE,
  repository: { url: REPOSITORY, source: 'github' },
  icons: [{ src: `${SITE}/favicon.svg`, mimeType: 'image/svg+xml', sizes: ['any'] }],
  version,
  packages: [{ registryType: 'npm', identifier: name, version, runtimeHint: 'npx', transport: { type: 'stdio' }, packageArguments: [{ type: 'positional', value: 'mcp' }] }],
});
console.log(`${name}@${version} ready in ${OUT}`);

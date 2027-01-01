/**
 * Installs out/npm like a user does (npx, with an empty cache) and works with it over MCP.
 * It finds what the tests cannot see: a library or a file left out of the bundle. Run `npm run package` first.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { z } from 'zod';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
/** Claude Code stops waiting for an MCP server after 30 s; the first start also downloads the package. */
const FIRST_START_LIMIT_MS = 25_000;
/** Nothing listens on port 1: a driver that loads says so, a driver left out says that it is missing. */
const DATABASES = { postgres: 'postgres://u:p@127.0.0.1:1/x', mysql: 'mysql://u:p@127.0.0.1:1/x', sqlserver: 'sqlserver://u:p@127.0.0.1:1/x' };

const ResultSchema = z.object({ isError: z.boolean().optional(), content: z.array(z.object({ text: z.string().optional() })) });

const dir = mkdtempSync(join(tmpdir(), 'oak-package-'));
const problems: string[] = [];
const check = (ok: boolean, what: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) problems.push(what);
};

const packed = spawnSync('npm', ['pack', '--pack-destination', `"${dir}"`, '--json'], { cwd: join(ROOT, 'out', 'npm'), encoding: 'utf8', shell: true });
const tarball = /"filename":\s*"([^"]+\.tgz)"/.exec(packed.stdout)?.[1];
if (!tarball) throw new Error(`npm pack failed: ${packed.stderr}`);

writeFileSync(join(dir, 'app.ts'), "import { helper } from './helper.js';\nexport const app = helper;\n");
writeFileSync(join(dir, 'helper.ts'), 'export const helper = 1;\n');

const urls = Object.fromEntries(Object.entries(DATABASES).map(([dialect, url]) => [`OAK_CHECK_${dialect.toUpperCase()}`, url]));
/** Stands in for the cloud: the agent greets it at the start with its token. */
let greeted = '';
const cloud = createServer((req, res) => {
  if (req.url === '/api/cloud/me') greeted = req.headers.authorization ?? '';
  res.setHeader('content-type', 'application/json').end('{}');
});
await new Promise<void>((ready) => cloud.listen(0, '127.0.0.1', ready));
const address = cloud.address();
if (address === null || typeof address === 'string') throw new Error('no port');
const account = { OAK_SERVER_URL: `http://127.0.0.1:${address.port}`, OAK_TOKEN: 'oak_check' };

const client = new Client({ name: 'check-package', version: '1' });
try {
  const started = Date.now();
  await client.connect(
    new StdioClientTransport({
      command: 'npx',
      args: ['-y', '--package', join(dir, tarball), 'open-arch-kit', 'mcp'],
      cwd: dir,
      env: { ...getDefaultEnvironment(), ...urls, ...account, npm_config_cache: join(dir, 'cache') },
    }),
    { timeout: 120_000 },
  );
  const ms = Date.now() - started;
  check(ms < FIRST_START_LIMIT_MS, `first start, download included: ${ms} ms`);
  const names = (await client.listTools()).tools.map((t) => t.name);
  check(['guide', 'command_help', 'cloud_edit_doc', 'cloud_look'].every((name) => names.includes(name)) && !names.includes('add_node'), `lists its tools, few of them: ${names.length}`);
  check(names.includes('cloud_create_doc') && !names.includes('live_preview'), 'draws in the online editor, not in a local panel');
  for (let i = 0; i < 50 && greeted === ''; i++) await new Promise((next) => setTimeout(next, 100));
  check(greeted === 'Bearer oak_check', 'greets the server with its token');

  const call = async (name: string, args: Record<string, unknown>): Promise<{ failed: boolean; text: string }> => {
    const { isError = false, content } = ResultSchema.parse(await client.callTool({ name, arguments: args }, undefined, { timeout: 60_000 }));
    return { failed: isError, text: content.map((c) => c.text ?? '').join('\n') };
  };
  const works = async (name: string, args: Record<string, unknown>, part: string): Promise<void> => {
    const { failed, text } = await call(name, args);
    check(!failed && text.includes(part), `${name}${failed ? `: ${text.slice(0, 200)}` : ''}`);
  };
  const home = join(dir, 'home');
  mkdirSync(join(home, '.cursor'), { recursive: true });
  const connected = spawnSync('npx', ['-y', '--package', `"${join(dir, tarball)}"`, 'open-arch-kit', 'connect', '--local', '--agent', 'cursor'], { cwd: dir, encoding: 'utf8', shell: true, env: { ...process.env, HOME: home, USERPROFILE: home, npm_config_cache: join(dir, 'cache') } });
  check(connected.status === 0 && readFileSync(join(home, '.cursor', 'mcp.json'), 'utf8').includes('open-arch-kit@latest'), `connect sets up an agent${connected.status === 0 ? '' : `: ${connected.stderr.slice(-300)}`}`);

  const [installed] = globSync('cache/_npx/*/node_modules', { cwd: dir }).map((found) => join(dir, found));
  if (!installed) throw new Error('npx left no installed package.');
  const oak = join(installed, 'open-arch-kit');
  const rustElk = join(oak, 'node_modules', '@openedges', 'elk-layout');
  check(existsSync(join(rustElk, 'LICENSE.md')) && existsSync(join(rustElk, 'NOTICE')), 'elk-rs comes with its licence and its notice');
  check(['THIRD_PARTY.md', join('dist', 'web', 'THIRD_PARTY.txt')].every((file) => existsSync(join(oak, file)) && readFileSync(join(oak, file), 'utf8').includes('serde_json')), 'the notices name the libraries inside elk-rs, in the package and in its panel');
  const inPackage = (...path: string[]): string => (existsSync(join(oak, ...path)) ? readFileSync(join(oak, ...path), 'utf8') : '');
  check(inPackage('LICENSE.md').includes('# PolyForm Shield License 1.0.0') && inPackage('package.json').includes('"SEE LICENSE IN LICENSE.md"'), 'comes with the licence of Oak');
  const [credit = 'none'] = /^Required Notice: .*$/m.exec(inPackage('LICENSE.md')) ?? [];
  const built = globSync(['dist/*.js', 'dist/chunks/*.js', 'dist/web/assets/*.js'], { cwd: oak });
  const unsigned = built.filter((file) => !inPackage(file).slice(0, 5000).includes(credit));
  check(built.length > 10 && unsigned.length === 0 && inPackage('dist', 'web', 'index.html').includes(credit), `each built file says whose it is${unsigned.length === 0 ? '' : `, but not ${unsigned.join(', ')}`}`);
  check(inPackage('dist', 'web', 'THIRD-PARTY-LICENSES.txt').includes('Meta Platforms') && inPackage('dist', 'THIRD-PARTY-LICENSES.txt').includes('Brian M. Carlson'), 'the libraries of the panel and of the command line come with their licences');
  const counting = built.filter((file) => /\/i\/v0\/e|posthog_cookieless|i\.posthog\.com|login_viewed|guest_started|diagram_created/.test(inPackage(file)));
  check(counting.length === 0, `has no code that counts its use${counting.length === 0 ? '' : `, but it is in ${counting.join(', ')}`}`);
  const notices = ['notices/Apache-2.0.txt', 'notices/icons/si.md'];
  check(notices.every((file) => inPackage(file) !== '' && inPackage('dist', 'web', file) === inPackage(file)), 'the notices of the icons are in the package and in its panel');
  check(!existsSync(join(installed, 'elkjs')), 'npm installs no other layout engine');
  check(![installed, join(oak, 'node_modules')].some((at) => existsSync(join(at, '@openedges')) && readdirSync(join(at, '@openedges')).some((name) => name.startsWith('elk-layout-'))), 'npm installs no native build of elk-rs');
  writeFileSync(join(dir, 'draw.oak'), 'flow right\na "A"\nb "B"\na -> b\n');
  const svg = join(dir, 'drawn', 'draw.svg');
  const draw = (): string => spawnSync(process.execPath, [join(oak, 'dist', 'cli.js'), 'render', 'draw.oak', '--formats', 'svg', '--out', 'drawn'], { cwd: dir, encoding: 'utf8' }).stderr;
  const said = draw();
  const drew = existsSync(svg) && readFileSync(svg, 'utf8').includes('<svg');
  check(drew, `draws a diagram${drew ? '' : `: ${said.slice(-300)}`}`);
  rmSync(svg, { force: true });
  renameSync(rustElk, `${rustElk}-away`);
  const broken = draw();
  renameSync(`${rustElk}-away`, rustElk);
  check(!existsSync(svg) && broken.includes('open-arch-kit') && broken.includes('@openedges/elk-layout'), `says that the layout engine is missing: ${broken.trim().split('\n')[0]}`);

  const code = join(dir, 'code');
  mkdirSync(code);
  for (let i = 0; i < 12; i++) writeFileSync(join(code, `m${i}.ts`), `import './m${(i + 1) % 12}';\n// ${'x'.repeat(100_000)}\n`);
  const mapped = spawnSync(process.execPath, [join(oak, 'dist', 'cli.js'), 'discover', code], { cwd: dir, encoding: 'utf8' }).stderr;
  const cores = Math.min(3, availableParallelism());
  check(mapped.includes(`Núcleos: ${cores} de `), `reads the code with ${cores} cores: ${mapped.trim().split('\n').at(-1)}`);

  await works('guide', { topic: 'dsl' }, '.oak');
  await works('find_icons_for', { concept: 'docker' }, 'docker');
  await works('list_shapes', { type: 'flow', filter: 'decision' }, '"label":"Decision"');
  await works('validate', { text: 'flow right\na "A" [icon: "aws4:lambda"]\nb "B" [icon: "si:docker"]\na -> b\n' }, '"valid":true');
  await works('discover_architecture', { dir, preview: false }, 'architecture');
  for (const dialect of Object.keys(DATABASES)) {
    const { text } = await call('discover_database', { dialect, urlEnv: `OAK_CHECK_${dialect.toUpperCase()}` });
    check(/ECONNREFUSED|Failed to connect/i.test(text), `${dialect} driver loads`);
    if (!/ECONNREFUSED|Failed to connect/i.test(text)) console.log(text.slice(0, 200));
  }
} finally {
  await client.close();
  cloud.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
if (problems.length > 0) process.exit(1);
process.exit(0);

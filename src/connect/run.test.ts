import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Computer } from './agents.js';
import { connectAgents, type ConnectArgs, type ConnectDeps } from './run.js';

const URL_ = 'https://oak.example';
const windows = process.platform === 'win32';
let home = '';
let ran: string[][] = [];
let said: string[] = [];
let printed: string[] = [];
let opened: string[] = [];
let addFails = '';

const program = (name: string): void => writeFileSync(join(home, 'bin', windows ? `${name}.exe` : name), '');
const cursorFile = (): string => join(home, '.cursor', 'mcp.json');

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'oak-connect-'));
  mkdirSync(join(home, 'bin'));
  [ran, said, printed, opened, addFails] = [[], [], [], [], ''];
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const computer = (): Computer => ({
  env: { PATH: join(home, 'bin') },
  home,
  windows,
  run: async (file, args) => {
    ran.push([/(\w+)(\.exe)?$/.exec(file)?.[1] ?? '', ...args]);
    return addFails && args[1] === 'add' ? { ok: false, output: addFails } : { ok: true, output: '' };
  },
});

/** A server that answers the claims one after another. */
function server(mode: 'cloud' | 'local', claims: (() => Response)[] = [], seconds = 600): { ask: typeof fetch; bodies: unknown[] } {
  const bodies: unknown[] = [];
  const ask: typeof fetch = async (input, init) => {
    const path = String(input).slice(URL_.length);
    if (typeof init?.body === 'string') bodies.push(JSON.parse(init.body));
    if (path === '/api/cloud/config') return Response.json({ mode, google: true, guestDays: 7 });
    if (path === '/api/cloud/connect') return Response.json({ device: 'secret', code: 'ABCD-EFGH', seconds }, { status: 201 });
    const next = claims.shift();
    if (path !== '/api/cloud/connect/claim' || !next) throw new Error(`unexpected ${path}`);
    return next();
  };
  return { ask, bodies };
}

const waiting = (): Response => Response.json({ state: 'waiting' });
const approved = (tokens: Record<string, string>) => (): Response => Response.json({ state: 'approved', tokens });

const connect = (args: Partial<ConnectArgs>, ask?: typeof fetch, more: ConnectDeps = {}): Promise<boolean> =>
  connectAgents(
    { url: URL_, print: false, ...args },
    { computer: computer(), ...(ask && { fetch: ask }), open: (url) => opened.push(url), sleep: async () => undefined, say: (line) => said.push(line), out: (text) => printed.push(text), ...more },
  );

const NPX = ['npx', '-y', 'open-arch-kit@latest', 'mcp'];

describe('connect', () => {
  it('authorizes in the browser and sets up each agent with its own token, in place of the older one', async () => {
    program('claude');
    program('codex');
    mkdirSync(join(home, '.cursor'));
    writeFileSync(cursorFile(), JSON.stringify({ theme: 'x', mcpServers: { other: { command: 'o' }, 'open-arch-kit': { command: 'node', args: ['old.js'] } } }));
    const { ask, bodies } = server('cloud', [waiting, waiting, approved({ claude: 'oak_a', codex: 'oak_b', cursor: 'oak_c' })]);
    expect(await connect({}, ask)).toBe(true);
    expect(opened).toEqual([`${URL_}/#/c/ABCD-EFGH`]);
    expect(bodies[0]).toMatchObject({ agents: ['claude', 'codex', 'cursor'] });
    expect(ran).toEqual([
      ['claude', 'mcp', 'remove', 'open-arch-kit', '--scope', 'user'],
      ['claude', 'mcp', 'add', 'open-arch-kit', '--scope', 'user', '-e', `OAK_SERVER_URL=${URL_}`, '-e', 'OAK_TOKEN=oak_a', '--', ...NPX],
      ['codex', 'mcp', 'add', 'open-arch-kit', '--env', `OAK_SERVER_URL=${URL_}`, '--env', 'OAK_TOKEN=oak_b', '--', ...NPX],
    ]);
    expect(JSON.parse(readFileSync(cursorFile(), 'utf8'))).toEqual({
      theme: 'x',
      mcpServers: { other: { command: 'o' }, 'open-arch-kit': { command: 'npx', args: NPX.slice(1), env: { OAK_SERVER_URL: URL_, OAK_TOKEN: 'oak_c' } } },
    });
    expect(said.join('\n')).toContain('ABCD-EFGH');
    expect(said.join('\n')).not.toContain('oak_');
  });

  it('asks for nothing in an editor of this computer, nor with local files', async () => {
    program('claude');
    expect(await connect({}, server('local').ask)).toBe(true);
    expect(ran.at(-1)).toEqual(['claude', 'mcp', 'add', 'open-arch-kit', '--scope', 'user', '-e', `OAK_SERVER_URL=${URL_}`, '--', ...NPX]);
    const ask = vi.fn<typeof fetch>();
    expect(await connect({ url: undefined }, ask)).toBe(true);
    expect(ran.at(-1)).toEqual(['claude', 'mcp', 'add', 'open-arch-kit', '--scope', 'user', '--', ...NPX]);
    expect(ask).not.toHaveBeenCalled();
    expect(opened).toEqual([]);
  });

  it('goes on after a cut in the network, and stops when the code is gone', async () => {
    program('codex');
    const cut = (): Response => {
      throw new TypeError('fetch failed');
    };
    expect(await connect({}, server('cloud', [cut, () => new Response('', { status: 502 }), approved({ codex: 'oak_b' })]).ask)).toBe(true);
    ran = [];
    await expect(connect({}, server('cloud', [waiting, () => new Response('', { status: 404 })]).ask)).rejects.toThrow('venció');
    expect(ran).toEqual([]);
  });

  it('stops when nobody says yes in time', async () => {
    program('codex');
    const { ask } = server('cloud', Array.from({ length: 200 }, () => waiting), 0.1);
    await expect(connect({}, ask, { sleep: () => new Promise((done) => setTimeout(done, 5)) })).rejects.toThrow('venció');
    expect(ran).toEqual([]);
  });

  it('prints the settings for another program, and only there the token', async () => {
    expect(await connect({ print: true }, server('cloud', [approved({ other: 'oak_z' })]).ask)).toBe(true);
    expect(JSON.parse(printed.join(''))).toEqual({ mcpServers: { 'open-arch-kit': { command: 'npx', args: NPX.slice(1), env: { OAK_SERVER_URL: URL_, OAK_TOKEN: 'oak_z' } } } });
    expect(said.join('')).not.toContain('oak_z');
    expect(said.join('')).toContain('Lleva tu token');
  });

  it('does not speak of a token when the settings have none', async () => {
    expect(await connect({ url: undefined, print: true })).toBe(true);
    expect(said.join('')).toContain('Agrega esto');
    expect(said.join('')).not.toContain('token');
  });

  it('says which agent failed, without its token, and still sets up the others', async () => {
    program('claude');
    mkdirSync(join(home, '.cursor'));
    addFails = 'bad value oak_a';
    expect(await connect({}, server('cloud', [approved({ claude: 'oak_a', cursor: 'oak_c' })]).ask)).toBe(false);
    expect(said.join('\n')).toContain('bad value ***');
    expect(said.join('\n')).not.toContain('oak_a');
    expect(readFileSync(cursorFile(), 'utf8')).toContain('oak_c');
  });

  it('never overwrites settings that it cannot read', async () => {
    mkdirSync(join(home, '.cursor'));
    writeFileSync(cursorFile(), '{ // mine\n "mcpServers": {} }');
    expect(await connect({ url: undefined })).toBe(false);
    expect(readFileSync(cursorFile(), 'utf8')).toBe('{ // mine\n "mcpServers": {} }');
  });

  it('says it when there is no agent or no editor', async () => {
    await expect(connect({}, server('cloud').ask)).rejects.toThrow('--print');
    program('claude');
    await expect(connect({}, async () => new Response('<html>'))).rejects.toThrow('no respondió como un editor');
  });
});

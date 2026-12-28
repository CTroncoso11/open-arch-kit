import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { z } from 'zod';
import { connectTexts } from '../i18n/connect.js';
import { PACKAGE, type Agent, type McpServerEntry } from './contract.js';

export interface Computer {
  env: NodeJS.ProcessEnv;
  home: string;
  windows: boolean;
  /** Runs a program and gives back what it said. */
  run: (file: string, args: string[]) => Promise<{ ok: boolean; output: string }>;
}

/** A .cmd only runs through the shell. Its arguments are ours or checked (see SAFE), so quotes are enough. */
const SAFE = /^[\w@.:/=+-]+$/;

function runProgram(file: string, args: string[]): Promise<{ ok: boolean; output: string }> {
  return new Promise((done) => {
    const script = /\.(cmd|bat)$/i.test(file);
    if (script && !args.every((arg) => SAFE.test(arg))) throw new Error(`Unsafe argument for ${file}`);
    const child = script ? spawn(`"${file}" ${args.join(' ')}`, { shell: true, windowsHide: true }) : spawn(file, args, { windowsHide: true });
    let output = '';
    child.stdout.on('data', (part: Buffer) => (output += part.toString()));
    child.stderr.on('data', (part: Buffer) => (output += part.toString()));
    child.stdin.end();
    child.on('error', (err) => done({ ok: false, output: err.message }));
    child.on('close', (code) => done({ ok: code === 0, output }));
  });
}

export const thisComputer = (): Computer => ({ env: process.env, home: homedir(), windows: process.platform === 'win32', run: runProgram });

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

/** Where a program is: in the PATH, or where its own installer leaves it. */
function programPath(name: string, { env, home, windows }: Computer): string | undefined {
  const path = Object.entries(env).find(([key]) => key.toUpperCase() === 'PATH')?.[1] ?? '';
  const folders = [...path.split(delimiter).filter(Boolean), join(home, '.local', 'bin'), join(home, `.${name}`, 'local')];
  const endings = windows ? ['.exe', '.cmd'] : [''];
  return folders.flatMap((folder) => endings.map((ending) => join(folder, name + ending))).find(isFile);
}

const cursorFolder = ({ home }: Computer): string => join(home, '.cursor');

/** The agents installed on this computer. */
export function findAgents(computer: Computer): Agent[] {
  const found: Agent[] = [];
  if (programPath('claude', computer)) found.push('claude');
  if (programPath('codex', computer)) found.push('codex');
  if (existsSync(cursorFolder(computer))) found.push('cursor');
  return found;
}

const SettingsSchema = z.looseObject({ mcpServers: z.record(z.string(), z.unknown()).optional() });

/** Adds the server to a settings file, keeping everything else in it. */
function writeSettings(file: string, entry: McpServerEntry): void {
  let settings: z.infer<typeof SettingsSchema> = {};
  if (existsSync(file)) {
    try {
      settings = SettingsSchema.parse(JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '') || '{}'));
    } catch {
      throw new Error(connectTexts().badSettings(file));
    }
  }
  const text = `${JSON.stringify({ ...settings, mcpServers: { ...settings.mcpServers, [PACKAGE]: entry } }, null, 2)}\n`;
  mkdirSync(dirname(file), { recursive: true });
  const half = `${file}.${process.pid}.tmp`;
  writeFileSync(half, text, { encoding: 'utf8', mode: 0o600 });
  renameSync(half, file);
}

/** Puts the MCP server in the settings of an agent, in place of an older one. */
export async function setUpAgent(agent: Exclude<Agent, 'other'>, entry: McpServerEntry, computer: Computer): Promise<void> {
  if (agent === 'cursor') return writeSettings(join(cursorFolder(computer), 'mcp.json'), entry);
  const file = programPath(agent, computer);
  if (!file) throw new Error(connectTexts().noProgram(agent));
  const flag = agent === 'claude' ? '-e' : '--env';
  const env = Object.entries(entry.env ?? {}).flatMap(([key, value]) => [flag, `${key}=${value}`]);
  /** Claude Code refuses a name it already has; Codex replaces it. */
  if (agent === 'claude') await computer.run(file, ['mcp', 'remove', PACKAGE, '--scope', 'user']);
  const scope = agent === 'claude' ? ['--scope', 'user'] : [];
  const { ok, output } = await computer.run(file, ['mcp', 'add', PACKAGE, ...scope, ...env, '--', entry.command, ...entry.args]);
  const token = entry.env?.OAK_TOKEN;
  if (!ok) throw new Error((token ? output.replaceAll(token, '***') : output).trim());
}

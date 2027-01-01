import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterEach, describe, expect, it } from 'vitest';
import { guideAnswer } from '../guide.js';
import { createMcpServer } from './server.js';
import { SERVER, call, connectClient, text } from './test-fakes.js';
import { COMMAND_TOOLS } from './tools-commands.js';

const ONLINE = { OAK_SERVER_URL: SERVER };
const opened: Client[] = [];

async function open(env: NodeJS.ProcessEnv): Promise<Client> {
  const client = await connectClient(createMcpServer(env));
  opened.push(client);
  return client;
}

async function listed(env: NodeJS.ProcessEnv): Promise<{ names: string[]; letters: number }> {
  const { tools } = await (await open(env)).listTools();
  return { names: tools.map(({ name }) => name), letters: JSON.stringify(tools).length };
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((client) => client.close()));
});

describe('the tools that an agent gets', () => {
  it('are few for the files of a computer, and the commands are behind command_help', async () => {
    const { names, letters } = await listed({});
    expect(names.length).toBeLessThanOrEqual(30);
    expect(letters).toBeLessThan(40_000);
    expect(names).toEqual(expect.arrayContaining(['guide', 'command_help', 'canvas_edit', 'diagram_create', 'diagram_open', 'diagram_save', 'list_comments', 'live_preview', 'discover_database', 'discover_architecture']));
    expect(names.filter((name) => COMMAND_TOOLS.includes(name))).toEqual([]);
    expect(names.filter((name) => name.startsWith('cloud_'))).toEqual([]);
  });

  it('are few with an account, and files and discovery are still possible', async () => {
    const { names, letters } = await listed(ONLINE);
    expect(names.length).toBeLessThanOrEqual(35);
    expect(letters).toBeLessThan(50_000);
    expect(names).toEqual(
      expect.arrayContaining(['cloud_look', 'cloud_rename_doc', 'cloud_delete_doc', 'cloud_share_doc', 'cloud_edit_doc', 'command_help', 'canvas_edit', 'convert', 'validate', 'diagram_save', 'discover_database', 'discover_architecture', 'drift_report']),
    );
    expect(names.filter((name) => [...COMMAND_TOOLS, 'live_preview', 'canvas_state', 'diagram_create', 'diagram_open', 'list_comments'].includes(name))).toEqual([]);
  });

  it.each<[string, NodeJS.ProcessEnv]>([
    ['without an account', {}],
    ['with an account', ONLINE],
  ])('are one for each command and nothing less with OAK_TOOLS=all, %s', async (_name, env) => {
    const few = await listed(env);
    const all = await listed({ ...env, OAK_TOOLS: 'all' });
    expect(all.names).toEqual(expect.arrayContaining([...COMMAND_TOOLS, ...few.names, 'diagram_create', 'diagram_open', 'list_comments']));
    expect(new Set(all.names).size).toBe(all.names.length);
  });
});

/** Values of a field of an answer that the descriptions explain. */
const ANSWER_VALUES = ['cannot_ask', 'too_large'];

/** Words of a text that look like a tool; other names of fields and of values have no `_` in these texts. */
const namedIn = (words: string): string[] => [...new Set(words.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [])];

describe('what an agent reads', () => {
  it.each<[string, NodeJS.ProcessEnv]>([
    ['without an account', {}],
    ['with an account', ONLINE],
  ])('names only tools it has or commands that command_help lists, %s', async (_name, env) => {
    const client = await open(env);
    const { tools } = await client.listTools();
    const commands = text(await call(client, 'command_help'));
    const known = new Set([...tools.map(({ name }) => name), ...namedIn(commands), ...ANSWER_VALUES, 'cloud_edit_doc', 'cloud_read_doc']);
    const words = [client.getInstructions() ?? '', ...tools.map(({ description }) => description ?? '')].join('\n');
    expect(namedIn(words).filter((name) => !known.has(name))).toEqual([]);
  });

  it('says how a command runs, and whether it is a tool too', async () => {
    expect((await open({})).getInstructions()).toMatch(/connect.*run in canvas_edit.*They are not tools/);
    expect((await open(ONLINE)).getInstructions()).toMatch(/connect.*run in cloud_edit_doc.*They are not tools/);
    expect((await open({ OAK_TOOLS: 'all' })).getInstructions()).toMatch(/They are also tools/);
  });

  it('command_help gives the list, the ones of a type, and all the arguments of some', async () => {
    const client = await open({});
    const [all, sequence] = [text(await call(client, 'command_help')), text(await call(client, 'command_help', { type: 'sequence' }))];
    expect(all).toContain('connect');
    expect(all).toContain('part_add');
    expect(sequence.length).toBeLessThan(all.length);
    const some = text(await call(client, 'command_help', { names: ['connect', 'align'] }));
    expect(some).toContain('fromCard');
    expect(some).toContain('mode');
  });

  it('guide gives the core and the index, and then a chapter', async () => {
    const client = await open({});
    expect((await call(client, 'guide', { topic: 'dsl' })).structuredContent).toEqual(guideAnswer('dsl'));
    expect((await call(client, 'guide', { topic: 'dsl', chapter: 'flow' })).structuredContent).toEqual(guideAnswer('dsl', 'flow'));
  });

  it('a template is made with the tool that the agent has', async () => {
    const adviceOf = async (env: NodeJS.ProcessEnv): Promise<string | undefined> => (await (await open(env)).listTools()).tools.find(({ name }) => name === 'list_starter_templates')?.description;
    expect(await adviceOf({})).toContain('diagram_create');
    const online = await adviceOf(ONLINE);
    expect(online).toContain('cloud_create_doc');
    expect(online).not.toContain('diagram_create');
  });
});

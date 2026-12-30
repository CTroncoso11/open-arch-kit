import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { optionsFromEnv, resolveConfig } from '../src/config.js';

const start = process.cwd();
let dir = '';
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-cloud-config-'));
  process.chdir(dir);
});
afterEach(async () => {
  process.chdir(start);
  await rm(dir, { recursive: true, force: true });
});

describe('optionsFromEnv people per document', () => {
  it('defaults to 200 and takes MAX_PEOPLE_PER_DOC', () => {
    expect(resolveConfig(optionsFromEnv({})).limits).toMatchObject({ peersPerDoc: 200, guestDocs: 20 });
    expect(resolveConfig(optionsFromEnv({ MAX_PEOPLE_PER_DOC: '40' })).limits.peersPerDoc).toBe(40);
    expect(() => optionsFromEnv({ MAX_PEOPLE_PER_DOC: '0' })).toThrow();
  });
});

describe('optionsFromEnv apps of the internet', () => {
  it('are off until MCP_WORKERS says how many, and never on in local mode', () => {
    expect(resolveConfig(optionsFromEnv({ OAK_MODE: 'cloud' })).mcp).toBeUndefined();
    expect(resolveConfig(optionsFromEnv({ OAK_MODE: 'cloud', MCP_WORKERS: '3' })).mcp).toMatchObject({ workers: 3, timeoutMs: 30_000 });
    expect(resolveConfig(optionsFromEnv({ OAK_MODE: 'cloud', MCP_WORKERS: '0' })).mcp).toBeUndefined();
    expect(resolveConfig(optionsFromEnv({ OAK_MODE: 'local', MCP_WORKERS: '3' })).mcp).toBeUndefined();
    expect(() => optionsFromEnv({ MCP_WORKERS: '17' })).toThrow();
  });

  it('give each process 768 MB, or what MCP_WORKER_MEMORY_MB says', () => {
    expect(resolveConfig(optionsFromEnv({ OAK_MODE: 'cloud', MCP_WORKERS: '2' })).mcp?.memoryMb).toBe(768);
    expect(resolveConfig(optionsFromEnv({ OAK_MODE: 'cloud', MCP_WORKERS: '2', MCP_WORKER_MEMORY_MB: '512' })).mcp?.memoryMb).toBe(512);
    expect(() => optionsFromEnv({ MCP_WORKER_MEMORY_MB: '64' })).toThrow();
  });
});

describe('optionsFromEnv PostHog', () => {
  it('counts only in cloud mode and with a token', () => {
    expect(resolveConfig(optionsFromEnv({ OAK_MODE: 'cloud' })).analytics).toBeUndefined();
    expect(resolveConfig(optionsFromEnv({ OAK_MODE: 'local', POSTHOG_KEY: 'phc_x' })).analytics).toBeUndefined();
    expect(resolveConfig(optionsFromEnv({ OAK_MODE: 'cloud', POSTHOG_KEY: 'phc_x' })).analytics).toEqual({ key: 'phc_x', host: 'https://eu.i.posthog.com' });
  });
});

describe('optionsFromEnv Notion', () => {
  const key = randomBytes(32);
  const encoded = key.toString('base64');

  it('takes the three variables together and decodes the 32-byte key', () => {
    const opts = optionsFromEnv({
      OAK_MODE: 'cloud',
      NOTION_CLIENT_ID: 'cid',
      NOTION_CLIENT_SECRET: 'csecret',
      SECRETS_KEY: encoded,
    });
    expect(opts.notion?.clientId).toBe('cid');
    expect(opts.notion?.clientSecret).toBe('csecret');
    expect(opts.notion?.secretsKey.equals(key)).toBe(true);
    expect(resolveConfig(opts).notion?.secretsKey.equals(key)).toBe(true);
    expect(resolveConfig(optionsFromEnv({})).limits.connectionsPerMinute).toBe(60);
  });

  it('refuses only some variables and names the missing one without printing values', () => {
    expect(() => optionsFromEnv({ OAK_MODE: 'cloud', NOTION_CLIENT_ID: 'cid-secreto', NOTION_CLIENT_SECRET: 'csecret' })).toThrow(/SECRETS_KEY/);
    try {
      optionsFromEnv({ OAK_MODE: 'cloud', NOTION_CLIENT_ID: 'cid-secreto', NOTION_CLIENT_SECRET: 'csecret' });
    } catch (err) {
      expect(String(err)).not.toContain('cid-secreto');
      expect(String(err)).not.toContain('csecret');
    }
  });

  it('refuses a key of another length without printing it', () => {
    const short = randomBytes(16).toString('base64');
    expect(() =>
      optionsFromEnv({ OAK_MODE: 'cloud', NOTION_CLIENT_ID: 'cid', NOTION_CLIENT_SECRET: 'csecret', SECRETS_KEY: short }),
    ).toThrow(/SECRETS_KEY/);
    try {
      optionsFromEnv({ OAK_MODE: 'cloud', NOTION_CLIENT_ID: 'cid', NOTION_CLIENT_SECRET: 'csecret', SECRETS_KEY: short });
    } catch (err) {
      expect(String(err)).not.toContain(short);
    }
  });
});

describe('optionsFromEnv data folder', () => {
  it('defaults to ./.open-arch-kit-data', () => {
    expect(optionsFromEnv({}).dataDir).toBe(join(process.cwd(), '.open-arch-kit-data'));
  });

  it('keeps ./.diagram-kit-data from before the rename when only that exists', async () => {
    await mkdir(join(dir, '.diagram-kit-data'));
    expect(optionsFromEnv({}).dataDir).toBe(join(process.cwd(), '.diagram-kit-data'));
  });

  it('honours OAK_DATA_DIR over both', async () => {
    await mkdir(join(dir, '.diagram-kit-data'));
    expect(optionsFromEnv({ OAK_DATA_DIR: join(dir, 'otra') }).dataDir).toBe(join(dir, 'otra'));
  });
});

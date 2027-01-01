import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StalePatchError, type FixResult } from 'oak-format/engine/visual-lint/fixes.js';
import { revisionOf } from 'oak-format/engine/visual-lint/lint.js';
import { RULE_IDS } from 'oak-format/engine/visual-lint/policy.js';
import { reportOf } from 'oak-format/engine/visual-lint/report.js';
import type { LintEngine } from '../lint/engine.js';
import { call, connectClient, text } from './test-fakes.js';
import { registerLintTools } from './tools-lint.js';

const report = (source: string) => reportOf([], { profile: 'standard', revision: revisionOf(source), rules: RULE_IDS, themes: ['light'], widths: [null], pages: 1 });

const engine: LintEngine = {
  lint: (source) => Promise.resolve(report(source)),
  fix: (source) => {
    const fixed = `${source}!`;
    const patch = { id: 'p1', revision: revisionOf(source), edits: [], findings: [] };
    const result: FixResult = { revision: patch.revision, patch, text: fixed, before: report(source), after: report(fixed), changed: ['a'], left: [] };
    return Promise.resolve(result);
  },
  apply: (source, patch) => {
    if (patch.revision !== revisionOf(source)) throw new StalePatchError('stale');
    return `${source}!`;
  },
};

let client: Client;
let dir = '';
let path = '';
beforeAll(async () => {
  const server = new McpServer({ name: 't', version: '0' });
  registerLintTools(server, engine);
  client = await connectClient(server);
  dir = mkdtempSync(join(tmpdir(), 'oak-lint-mcp-'));
  path = join(dir, 'a.oak');
  writeFileSync(path, 'flow');
});
afterAll(async () => {
  await client.close();
  rmSync(dir, { recursive: true, force: true });
});

const said = async (name: string, args: Record<string, unknown>) => {
  const res = await call(client, name, args);
  return { isError: res.isError === true, text: text(res) };
};

describe('diagram_lint', () => {
  it('takes a text or an absolute path, one of them', async () => {
    expect(JSON.parse((await said('diagram_lint', { text: 'flow' })).text)).toMatchObject({ status: 'pass', findings: 0, blocking: 0, list: [] });
    expect((await said('diagram_lint', { path })).isError).toBe(false);
    for (const args of [{}, { path, text: 'flow' }, { path: 'a.oak' }]) expect((await said('diagram_lint', args)).isError).toBe(true);
  });
});

describe('diagram_autofix', () => {
  it('previews without writing, and applies only the preview that it gave', async () => {
    const preview = JSON.parse((await said('diagram_autofix', { path, mode: 'preview' })).text) as { revision: string; patchId: string; diff: string };
    expect(preview.diff).toContain('+flow!');
    expect(readFileSync(path, 'utf8')).toBe('flow');
    const args = { path, mode: 'apply', expectedRevision: preview.revision, patchId: preview.patchId };
    expect((await said('diagram_autofix', { ...args, patchId: 'other' })).isError).toBe(true);
    expect((await said('diagram_autofix', { path, mode: 'apply' })).isError).toBe(true);
    expect((await said('diagram_autofix', args)).isError).toBe(false);
    expect(readFileSync(path, 'utf8')).toBe('flow!');
    expect((await said('diagram_autofix', args)).isError).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe('flow!');
  });
});

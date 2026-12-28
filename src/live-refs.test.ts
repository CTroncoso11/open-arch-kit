import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noFileRefs } from './diagram-ref.js';
import { drawSource, sheetOf } from './draw-source.js';
import { failureOf } from 'oak-format/engine/failure.js';
import { liveClient, makeWorkspace, removeWorkspace } from './integration-helpers.js';
import { startLive, type LiveServer } from './live.js';
import { insideRoot } from './live-source.js';

const SECRET = 'SECRETO-7731';
const SECRET_FLOW = JSON.stringify({ type: 'flow', nodes: [{ id: 'a', label: SECRET }], edges: [] });
const INSIDE_FLOW = JSON.stringify({ type: 'flow', nodes: [{ id: 'a', label: 'Adentro' }], edges: [] });

const pagesOf = (file: string): string => JSON.stringify({ type: 'pages', pages: [{ id: 'p', name: 'P', diagram: { file } }] });

let outside = '';
let secretFile = '';
let envFile = '';

beforeAll(async () => {
  outside = await mkdtemp(join(tmpdir(), 'oak-refs-outside-'));
  secretFile = join(outside, 'secret.json');
  envFile = join(outside, 'secret.env');
  await writeFile(secretFile, SECRET_FLOW);
  await writeFile(envFile, `DATABASE_URL=postgres://admin:${SECRET}@db/prod\n`);
});

afterAll(async () => {
  await rm(outside, { recursive: true, force: true });
});

describe('noFileRefs refuses { file } references without reading the file', () => {
  const refusal = async (work: () => Promise<unknown>): Promise<ReturnType<typeof failureOf>> => {
    try {
      await work();
    } catch (err) {
      return failureOf(err);
    }
    throw new Error('work did not fail');
  };

  it.each([
    ['a pages document', (): string => pagesOf(secretFile)],
    ['a pages document pointing at a non-diagram file', (): string => pagesOf(envFile)],
  ])('refuses the { file } references of %s without reading the file', async (_name, text) => {
    const body = await refusal(() => drawSource({ file: 'x.json', text: text() }, noFileRefs));
    expect(body.status, body.error).toBe(400);
    expect(body.error).toContain('Las referencias a archivos no existen en la nube.');
    expect(body.error).not.toContain(SECRET);
    expect(body.error).not.toContain(outside);
  });

  it('says the same for a missing file, so it does not reveal what exists', async () => {
    const body = await refusal(() => drawSource({ file: 'x.json', text: pagesOf(join(outside, 'nada.json')) }, noFileRefs));
    expect(body.status).toBe(400);
    expect(body.error).not.toContain('ENOENT');
  });

  it('refuses them on export too', async () => {
    const body = await refusal(() => sheetOf({ file: 'x.json', text: pagesOf(secretFile) }, noFileRefs, false));
    expect(body.status).toBe(400);
    expect(body.error).not.toContain(SECRET);
  });
});

describe('files mode keeps { file } references inside the watched folder', () => {
  let dir = '';
  let live: LiveServer;
  const { api } = liveClient(() => live.url);

  beforeAll(async () => {
    dir = await makeWorkspace([], { 'inside.json': INSIDE_FLOW });
    live = await startLive({ dir, port: 0, discovery: false });
  });

  afterAll(async () => {
    await live?.close();
    await removeWorkspace(dir);
  });

  const render = async (text: string): Promise<Response> => {
    await writeFile(join(dir, 'doc.json'), text);
    return api('/api/render?file=doc.json');
  };

  it('draws a page whose diagram is in the folder', async () => {
    const res = await render(pagesOf('inside.json'));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Adentro');
  });

  it.each([
    ['an absolute path', (): string => secretFile],
    ['a relative path that climbs out', (): string => '../' + secretFile.split(/[\\/]/).slice(-2).join('/')],
  ])('refuses a page diagram outside the folder given as %s', async (_name, file) => {
    const abs = join(dir, 'escape.json');
    const failure = await drawSource({ file: abs, text: pagesOf(file()) }, insideRoot(dir)(abs)).catch((err: unknown) => failureOf(err));
    if (!('status' in failure)) throw new Error('it was drawn');
    expect(failure.status).toBe(403);
    expect(failure.error).not.toContain(SECRET);
  });
});

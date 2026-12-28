import { describe, expect, it, vi } from 'vitest';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { depsOf, FLOW_OAK, inputOf, PNG, scripted, turnText } from '../test-utils/assist-chat.js';
import type { AskDeps, AskInput } from './ask.js';
import type { ToolAnswer } from './chat.js';
import { WorkingCopy } from './copy.js';
import { ANSWER_LETTERS, answerCall, toolSpecs, type Bench, type StepSaid } from './tools.js';

const PAGES = `pages "Tienda" [format: 2]
style .critico [fill: "#fde8e8"]
page uno "Uno"
  flow right
  a "A" [class: critico]
  b "B"
  a -> b
page dos "Dos"
  flow right
  c "C"
  d "D"
  c -> d : va
`;

const ARCH = `architecture right format 3
title "Compra"
color marca "#c33c00"
style .pago [color: marca]
motion late 600ms
  at 50% [scale: 1.2]
body pedido json """
{ "id": 1 }
"""
app "App"
zone gcp "GCP"
  api "API" [tech: nestjs]
  db "Pedidos"
app -> api : Paga [class: pago]
api -> db
`;

interface Place {
  copy: WorkingCopy;
  steps: StepSaid[];
  use: (name: string, args?: unknown) => Promise<ToolAnswer & { text: string }>;
}

async function place(over: Partial<AskInput> = {}, own: Partial<AskDeps> = {}): Promise<Place> {
  const input = inputOf(over);
  const deps = depsOf(scripted().chat, own);
  const copy = new WorkingCopy(input, deps);
  const bench: Bench = { copy, format: input.format, book: await deps.guide(), find: deps.find, drawn: {}, ...(input.page ? { page: input.page } : {}), ...(deps.look ? { look: deps.look } : {}) };
  const steps: StepSaid[] = [];
  return {
    copy,
    steps,
    async use(name, args = {}) {
      const answer = await answerCall({ id: 'x', name, input: args }, bench, (step) => void steps.push(step));
      return { ...answer, text: turnText({ role: 'tools', answers: [answer] }) };
    },
  };
}

describe('the tools that a model is given', () => {
  it('say their arguments as the JSON Schema of an object, and look only where something can draw', () => {
    const specs = toolSpecs(true);
    expect(specs.map(({ name }) => name)).toEqual(['read', 'guide', 'command_help', 'run_commands', 'edit_text', 'write_file', 'restore', 'find', 'look']);
    for (const { schema } of specs) {
      expect(schema).toMatchObject({ type: 'object', properties: expect.any(Object) });
      expect(schema).not.toHaveProperty('$schema');
      expect(schema).not.toHaveProperty('anyOf');
    }
    expect(toolSpecs(false).map(({ name }) => name)).not.toContain('look');
  });
});

describe('read', () => {
  it('outline: what there is, by kinds, with its definitions', async () => {
    const { use } = await place({ text: ARCH });
    const { text } = await use('read', { what: 'outline' });
    expect(text).toMatchInlineSnapshot(`
      "format 3 · 15 lines, 278 letters
      type: architecture "Compra"
      edges (2): app->api "Paga", api->db
      nodes (3): app "App", api "API", db "Pedidos"
      zones (1): gcp "GCP"
      definitions · colors: marca · styles: .pago · motions: late · bodies: pedido"
    `);
  });

  it('outline of a document: its pages, and what the open one has', async () => {
    const { use } = await place({ text: PAGES, page: 'dos' });
    const { text } = await use('read', { what: 'outline' });
    expect(text).toContain('- uno "Uno" (flow)\n- dos "Dos" (flow) ← this one');
    expect(text).toContain('nodes (2): c "C", d "D"');
    expect((await use('read', { what: 'outline', page: 'uno' })).text).toContain('nodes (2): a "A", b "B"');
  });

  it.each(['sequence', 'mindmap', 'gantt', 'gitgraph', 'chart', 'wireframe', 'sankey', 'topic'])('outline of a %s names its parts', async (type) => {
    const source: Record<string, string> = {
      sequence: 'sequence\nactor cli "Cliente"\nservice api "API"\ncli -> api : pide\nalt "bien"\n  api --> cli : 200\nend\n',
      mindmap: 'mindmap\nroot Producto\n  Crecimiento\n    SEO\n',
      gantt: 'gantt\nsection "Diseño"\n  uno "Uno" [start: 2026-11-02, duration: 2w]\n',
      gitgraph: 'gitgraph\ncommit Inicial [id: c1]\n',
      chart: 'chart bar\ncategories Ene, Feb\nseries "Ventas" 1, 2\n',
      wireframe: 'wireframe\nscreen "Login"\n  button Entrar\n',
      sankey: 'sankey format 3\nnode a "A"\nnode b "B"\na -> b : 3\n',
      topic: 'topic pedidos "Pedidos" format 3\npartitions 2\ngroup g "Grupo"\n',
    };
    const named: Record<string, string> = { sequence: 'cli->api "pide"', mindmap: 'root.children.0 "Crecimiento"', gantt: 'uno "Uno"', gitgraph: 'c1', chart: 'Ventas', wireframe: 'Entrar', sankey: 'a->b', topic: 'g "Grupo"' };
    const { use } = await place({ text: source[type] ?? '' });
    expect((await use('read', { what: 'outline' })).text).toContain(named[type]);
  });

  it('elements: their lines with all that is inside, and their connections', async () => {
    const { use, steps } = await place({ text: ARCH });
    expect((await use('read', { what: 'elements', ids: ['api', 'gcp', 'app->api'] })).text).toBe(
      [
        'api:\n12|   api "API" [tech: nestjs]',
        'its connection app->api:\n14| app -> api : Paga [class: pago]',
        'its connection api->db:\n15| api -> db',
        'gcp:\n11| zone gcp "GCP"\n12|   api "API" [tech: nestjs]\n13|   db "Pedidos"',
        'app->api:\n14| app -> api : Paga [class: pago]\n',
      ].join('\n'),
    );
    expect(steps.at(-1)).toEqual({ kind: 'read', state: 'done', detail: 'api, gcp, app->api' });
  });

  it('elements: also what the file defines, and what does not exist does not hide the rest', async () => {
    const { use } = await place({ text: ARCH });
    const { text, isError } = await use('read', { what: 'elements', ids: ['late', 'pago', 'pedido', 'fantasma', 'db'] });
    expect(isError).toBeUndefined();
    expect(text).toContain('late:\n5| motion late 600ms\n6|   at 50% [scale: 1.2]\n');
    expect(text).toContain('pago:\n4| style .pago');
    expect(text).toContain('pedido:\n7| body pedido json """\n8| { "id": 1 }\n9| """\n');
    expect(text).toMatch(/fantasma: .*fantasma/);
    expect(text).toContain('13|   db "Pedidos"');
  });

  it('elements of a page, with the styles of its file, and of a JSON', async () => {
    const { use } = await place({ text: PAGES, page: 'dos' });
    expect((await use('read', { what: 'elements', ids: ['c', 'critico'] })).text).toContain('10|   c "C"\nits connection c->d:\n12|   c -> d : va\ncritico:\n2| style .critico');
    const json = await place({ file: 'a.json', format: 'json', text: '{\n  "type": "flow",\n  "nodes": [\n    {\n      "id": "a",\n      "label": "A"\n    }\n  ],\n  "edges": []\n}\n' });
    expect((await json.use('read', { what: 'elements', ids: ['a'] })).text).toBe('a:\n4|     {\n5|       "id": "a",\n6|       "label": "A"\n7|     }\n');
  });

  it('lines: with their numbers, by ranges, and cut when they are too many', async () => {
    const { use } = await place();
    expect((await use('read', { what: 'lines', from: 2, to: 3 })).text).toBe('2| a "A"\n3| b "B"\n');
    expect(await use('read', { what: 'lines', from: 9 })).toMatchObject({ isError: true, text: 'The text has 4 lines.' });
    const long = await place({ text: `flow right\n${Array.from({ length: 3000 }, (_, i) => `n${i} "Paso ${i}"`).join('\n')}\n` });
    const { text } = await long.use('read', { what: 'lines' });
    expect(text.length).toBeLessThan(ANSWER_LETTERS + 200);
    const next = Number(/Go on with from: (\d+)/.exec(text)?.[1]);
    expect((await long.use('read', { what: 'lines', from: next, to: next })).text).toContain(`${next}| n${next - 2} `);
    expect(text).toContain(`${next - 1}| `);
  });

  it('lines: only those that have some words', async () => {
    const { use } = await place();
    expect((await use('read', { what: 'lines', having: '"b"' })).text).toBe('3| b "B"\n');
    expect((await use('read', { what: 'lines', having: 'zeta' })).text).toBe('No line has "zeta".');
    const long = await place({ text: `flow right\n${Array.from({ length: 3000 }, (_, i) => `n${i} "Paso ${i}"`).join('\n')}\n` });
    const { text } = await long.use('read', { what: 'lines', having: 'paso' });
    const next = Number(/Go on with from: (\d+)/.exec(text)?.[1]);
    expect(text).toContain(`${next - 1}| `);
    expect(text.length).toBeLessThan(ANSWER_LETTERS + 200);
  });

  it('a JSON in one line is cut, and says how to go on', async () => {
    const nodes = Array.from({ length: 2000 }, (_, i) => ({ id: `n${i}`, label: `Paso ${i}` }));
    const { use } = await place({ file: 'a.json', format: 'json', text: JSON.stringify({ type: 'flow', nodes, edges: [] }) });
    const { text } = await use('read', { what: 'lines' });
    expect(text.length).toBeLessThan(ANSWER_LETTERS + 200);
    expect(text).toContain('use commands');
    expect((await use('read', { what: 'outline' })).text).toContain('and 1811 more');
  });

  it('an empty or broken text does not break it', async () => {
    const empty = await place({ text: '' });
    expect((await empty.use('read', { what: 'lines' })).text).toBe('The file is empty.');
    const broken = await place({ file: 'a.json', format: 'json', text: '{"type":' });
    expect((await broken.use('read', { what: 'outline' })).isError).toBeUndefined();
    expect((await broken.use('read', { what: 'elements', ids: ['a'] })).text).toContain('cannot be read as a diagram');
  });
});

describe('guide, command_help and find', () => {
  it('give a chapter, the arguments of a command and names that exist', async () => {
    const { use, steps } = await place();
    expect((await use('guide', { chapter: 'styles' })).text).toContain('style');
    expect(steps.at(-1)?.detail).toBe('Estilos y colores');
    expect(await use('guide', { chapter: 'nada' })).toMatchObject({ isError: true, text: expect.stringContaining('- styles:') });
    expect((await use('command_help', { names: ['align'] })).text).toContain('"mode"');
    expect((await use('find', { words: 'cola' })).text).toBe('icon: cola');
  });

  it('give whole the help of the usual commands, and name those that did not fit', async () => {
    const { use } = await place();
    expect((await use('command_help', { names: ['set_text', 'style'] })).text).not.toContain('no room');
    const { text } = await use('command_help', { names: ['style', 'animation_edit', 'align'] });
    expect(text).toContain('There was no room for: animation_edit, align.');
    expect(text).not.toContain('(Cut:');
  });

  it('give each chapter whole', async () => {
    const { use } = await place();
    for (const { id, text } of (await depsOf(scripted().chat).guide()).chapters) expect((await use('guide', { chapter: id })).text).toBe(text);
  });

  it('cut a very long answer', async () => {
    const { use } = await place({}, { find: async () => 'x'.repeat(ANSWER_LETTERS * 2) });
    expect((await use('find', { words: 'todo' })).text).toMatch(new RegExp(`Cut: ${ANSWER_LETTERS} letters more`));
  });
});

describe('run_commands', () => {
  it('shows how the text is now, and measures again before each command that needs it', async () => {
    const boxes = vi.fn(depsOf(scripted().chat).boxes);
    const { use, copy } = await place({}, { boxes });
    const { text } = await use('run_commands', { calls: [{ name: 'align', args: { ids: ['a', 'b'], mode: 'top' } }, { name: 'set_text', args: { id: 'a', text: 'Uno' } }, { name: 'align', args: { ids: ['a', 'b'], mode: 'left' } }] });
    expect(text).toMatch(/How it is written now:\na:\n\d\| a "Uno" @ .*\nb:/);
    expect(boxes).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(boxes.mock.calls[1]?.[0])).toContain('Uno');
    expect(parseOak(copy.text).errors).toEqual([]);
  });

  it('goes to the page that is open, or to the one that it names', async () => {
    const { use, copy } = await place({ text: PAGES, page: 'dos' });
    await use('run_commands', { calls: [{ name: 'set_text', args: { id: 'c', text: 'Cambiado' } }, { name: 'set_text', args: { id: 'a', text: 'Otro' }, page: 'uno' }] });
    expect(copy.text).toContain('c "Cambiado"');
    expect(copy.text).toContain('a "Otro"');
    expect(await use('run_commands', { calls: [{ name: 'set_text', args: { id: 'a', text: 'X' } }] })).toMatchObject({ isError: true });
  });

  it('keeps the shape of a JSON', async () => {
    const text = '{\n  "type": "flow",\n  "nodes": [{ "id": "a", "label": "A" }, { "id": "b", "label": "B" }],\n  "edges": []\n}\n';
    const { use, copy } = await place({ file: 'a.json', format: 'json', text });
    await use('run_commands', { calls: [{ name: 'set_text', args: { id: 'a', text: 'Uno' } }] });
    expect(copy.text).toBe(text.replace('"A"', '"Uno"'));
  });

  it.each([
    ['replace', { text: 'flow right\n' }],
    ['paste', { fragment: {} }],
    ['raw_set', { path: 'title', value: 'x' }],
    ['explota', {}],
  ])('has no %s', async (name, args) => {
    const { use, copy } = await place();
    expect(await use('run_commands', { calls: [{ name, args }] })).toMatchObject({ isError: true, text: expect.stringContaining(name) });
    expect(copy.changed).toBe(false);
  });

  it('says all the wrong arguments at once, and what to use in place of a refused command', async () => {
    const { use } = await place();
    expect((await use('run_commands', { calls: [{ name: 'align', args: { ids: ['a'], mode: 'diagonal' } }, { name: 'explota' }] })).text).toMatch(/#1 align: mode.*#2 explota/s);
    const { text } = await use('run_commands', { calls: [{ name: 'set_fields', args: { ids: ['a'], fields: { label: 'X' } } }] });
    expect(text).toContain('set_text');
    expect(text).not.toContain('canvas_edit');
  });

  it('does not run on a text with errors, and says them', async () => {
    const { use } = await place({ text: 'flow right\na "A" [fil: "#ff0000"]\n' });
    expect((await use('run_commands', { calls: [{ name: 'set_text', args: { id: 'a', text: 'X' } }] })).text).toMatch(/line 2:.*fill/s);
    const empty = await place({ text: '' });
    expect((await empty.use('run_commands', { calls: [{ name: 'add_node', args: { label: 'X' } }] })).text).toContain('write_file');
  });
});

describe('edit_text, write_file and restore', () => {
  it('restore leaves the text of the person', async () => {
    const { use, copy } = await place();
    await use('write_file', { text: 'architecture\nx "X"\n' });
    expect(copy.changed).toBe(true);
    await use('restore');
    expect(copy.text).toBe(FLOW_OAK);
    expect(copy.changed).toBe(false);
  });

  it('replace pieces that are there once, with any sign in them', async () => {
    const { use, copy } = await place();
    const { text } = await use('edit_text', { edits: [{ old_text: 'b "B"', new_text: 'b "$& $1"\nc "C"' }, { old_text: 'c "C"', new_text: 'c "C2"' }] });
    expect(copy.text).toBe('flow right\na "A"\nb "$& $1"\nc "C2"\na -> b\n');
    expect(text).toBe('2 pieces replaced.\nThe text has no problems.');
  });

  it('all or none, and say how many times each piece was found', async () => {
    const { use, copy } = await place({ text: 'flow right\na "A"\nb "A"\na -> b\n' });
    const { text, isError } = await use('edit_text', { edits: [{ old_text: 'a -> b', new_text: 'b -> a' }, { old_text: '"A"', new_text: '"X"' }, { old_text: '"Z"', new_text: '' }] });
    expect(isError).toBe(true);
    expect(text).toMatch(/edit 2: old_text was found 2 times \(lines 2, 3\).*\nedit 3: old_text was found 0 times/);
    expect(copy.changed).toBe(false);
  });

  it('keep the line ends of the file', async () => {
    const { use, copy } = await place({ text: FLOW_OAK.replaceAll('\n', '\r\n') });
    await use('edit_text', { edits: [{ old_text: 'a "A"\nb "B"', new_text: 'a "A"\nb "B"\nc "C"' }] });
    expect(copy.text).toBe('flow right\r\na "A"\r\nb "B"\r\nc "C"\r\na -> b\r\n');
  });

  it('answer with all the problems of what they left', async () => {
    const { use, copy } = await place({ text: '' });
    const { text, isError } = await use('write_file', { text: 'architecture\napi "API" [fil: "#ff0000"]\napi -> nada : x' });
    expect(isError).toBeUndefined();
    expect(text).toMatch(/3 lines\.\nThe text has 2 problems.*fill.*nada/s);
    expect(copy.text.endsWith('\n')).toBe(true);
  });

  it('never lower the format of the file', async () => {
    const { use, copy } = await place({ text: ARCH });
    expect(await use('write_file', { text: 'architecture right\na "A"\n' })).toMatchObject({ isError: true, text: expect.stringContaining('format 3') });
    expect(await use('edit_text', { edits: [{ old_text: ' format 3', new_text: ' format 2' }] })).toMatchObject({ isError: true });
    expect(copy.text).toBe(ARCH);
    expect((await use('write_file', { text: 'architecture right format 3\na "A"\n' })).isError).toBeUndefined();
  });
});

describe('look', () => {
  it('gives the image of the copy, of the open page or of another', async () => {
    const look = vi.fn(async () => PNG);
    const { use, copy } = await place({ text: PAGES, page: 'dos' }, { look });
    expect((await use('look')).parts).toContainEqual(PNG);
    await use('look', { page: 'uno' });
    expect(look.mock.calls).toEqual([[copy.text, 'dos'], [copy.text, 'uno']]);
  });

  it('does not send the same drawing twice', async () => {
    const look = vi.fn(async () => PNG);
    const { use } = await place({}, { look });
    await use('look');
    expect((await use('look')).text).toContain('the same');
    await use('edit_text', { edits: [{ old_text: '"B"', new_text: '"C"' }] });
    expect((await use('look')).parts).toContainEqual(PNG);
    expect(look).toHaveBeenCalledTimes(2);
  });

  it('does not draw a text with problems: it says them', async () => {
    const look = vi.fn(async () => PNG);
    const { use } = await place({ text: 'flow right\na -> nada\n' }, { look });
    expect(await use('look')).toMatchObject({ isError: true, text: expect.stringContaining('nada') });
    expect(look).not.toHaveBeenCalled();
  });
});

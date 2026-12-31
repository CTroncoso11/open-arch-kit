import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseDiagram } from 'oak-format/engine/render/index.js';
import { convertSource } from './draw-source.js';
import { readSource } from './read-source.js';
import { formatOf, loadSource, SOURCE_EXTENSIONS, SourceError, sourceFormat, type SourceFormat } from './source.js';
import { tempDir, type TempDir } from 'oak-format/engine/test-utils.js';
import { DiagramSpecSchema } from 'oak-format/engine/types.js';

function thrown(work: () => unknown): unknown {
  try {
    work();
  } catch (err) {
    return err;
  }
  throw new Error('se esperaba una excepción');
}

function sourceError(work: () => unknown): SourceError {
  const err = thrown(work);
  if (!(err instanceof SourceError)) throw err;
  return err;
}

const JSON_BAD_ID = ['{', '  "type": "flow",', '  "nodes": [', '    { "id": "ok" },', '    { "id": "mal id" }', '  ],', '  "edges": []', '}'].join('\n');
const OAK_FLOW = ['# comentario', 'flow right', '', 'start inicio', 'a "Hola" [tech: nopes]', 'inicio -> a', ''].join('\n');
const OAK_DANGLING = ['flow', '', 'start inicio', 'a "Hola"', 'inicio -> a', 'a -> fantasma', ''].join('\n');

describe('formatOf', () => {
  it.each(Object.entries(SOURCE_EXTENSIONS))('maps %s', (ext, format) => {
    expect(formatOf(`dir/archivo${ext}`)).toBe(format);
    expect(formatOf(`DIR/ARCHIVO${ext.toUpperCase()}`)).toBe(format);
  });

  it.each(['x.txt', 'x', 'x.json.bak', '.oak/archivo'])('returns undefined for %s', (path) => {
    expect(formatOf(path)).toBeUndefined();
  });
});

describe('sourceFormat', () => {
  it('reads a D2 text whose first name is a word of the .oak language', () => {
    for (const word of ['topic', 'state', 'class', 'flow', 'pages']) for (const rest of [' -> api', ': Name\nx -> api', '.shape: circle\nx -> api', ' <-> api']) expect(sourceFormat(`${word}${rest}\n`), word + rest).toBe('d2');
    expect(sourceFormat('flow right\na -> b\n')).toBe('oak');
    const start = performance.now();
    sourceFormat(`flow${' '.repeat(50_000)}x`);
    sourceFormat(`${' '.repeat(50_000)}# x`);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('trusts the file name over the content', () => {
    expect(sourceFormat('{ "type": "flow" }', 'x.oak')).toBe('oak');
    expect(sourceFormat('flow\n', 'x.MMD')).toBe('mermaid');
  });

  it('sniffs JSON from a leading brace', () => {
    expect(sourceFormat('\n   { "type": "flow" }')).toBe('json');
    expect(sourceFormat('{}', 'pegado.txt')).toBe('json');
  });

  it.each(['flow', 'architecture down', 'sequence', 'er', 'class', 'state', 'gitgraph', 'chart pie', 'wireframe'])(
    'recognizes the .oak-only keyword in %j',
    (head) => {
      expect(sourceFormat(`${head}\nx -> y\n`)).toBe('oak');
    },
  );

  it('skips # comment lines before the first keyword', () => {
    expect(sourceFormat('# título\n  # otra nota\n\nsequence\na -> b : hola\n')).toBe('oak');
  });

  it.each<[string, SourceFormat]>([
    ['flowchart LR\n  A --> B\n', 'mermaid'],
    ['sequenceDiagram\n  A->>B: hola\n', 'mermaid'],
    ['mindmap\n  root((R))\n', 'mermaid'],
    ['workspace {\n  model {\n  }\n}\n', 'structurizr'],
    ['x -> y: llama\n', 'd2'],
  ])('falls back to detectFormat for %j', (text, format) => {
    expect(sourceFormat(text)).toBe(format);
  });

  it('defaults to oak when nothing matches', () => {
    expect(sourceFormat('')).toBe('oak');
    expect(sourceFormat('random words')).toBe('oak');
  });
});

describe('loadSource json', () => {
  it('returns parsed data without errors or losses', () => {
    const s = loadSource('{ "type": "flow", "nodes": [{ "id": "a" }], "edges": [] }', 'json');
    expect(s.errors).toEqual([]);
    expect(s.losses).toEqual([]);
    expect(parseDiagram(s.data).type).toBe('flow');
  });

  it('turns a syntax error into a diagnostic with line and column', () => {
    const s = loadSource('{\n  "type": "flow"\n  "nodes": []\n}', 'json');
    expect(s.data).toBeUndefined();
    expect(s.errors).toEqual([{ line: 3, col: 3, endCol: 10, message: 'JSON: falta ","', path: '' }]);
  });

  it('maps a ZodError path to the line of the bad value', () => {
    const s = loadSource(JSON_BAD_ID, 'json');
    const err = thrown(() => parseDiagram(s.data));
    expect(s.diagnose(err)).toEqual([{ line: 5, col: 7, endCol: 21, message: 'id: solo letras, números, _ . -', path: 'nodes.1.id' }]);
  });

  it('places a thrown Error on the line that mentions the quoted id', () => {
    const text = '{\n  "type": "flow",\n  "nodes": [{ "id": "a" }],\n  "edges": [\n    { "from": "a", "to": "zeta" }\n  ]\n}';
    const [d] = loadSource(text, 'json').diagnose(new Error('Conexión a → zeta: no existe el nodo "zeta".'));
    expect(d).toMatchObject({ line: 5, path: 'edges.0.to' });
  });

  it('diagnoses on line 1 when the text never parsed into a tree', () => {
    expect(loadSource('', 'json').diagnose(new Error('x'))).toEqual([{ line: 1, col: 1, endCol: 2, message: 'x', path: '' }]);
  });
});

describe('loadSource oak', () => {
  it('parses the text into spec input', () => {
    const s = loadSource(OAK_DANGLING, 'oak');
    expect(s.errors).toEqual([]);
    expect(s.data).toMatchObject({ type: 'flow', nodes: [{ id: 'inicio', kind: 'start' }, { id: 'a', label: 'Hola' }] });
  });

  it('reports parser errors with their own line', () => {
    const s = loadSource('flow right\n\na "Hola" sobra\n', 'oak');
    expect(s.errors[0]?.line).toBe(3);
  });

  it('maps a ZodError path through locate to the source line', () => {
    const s = loadSource(OAK_FLOW, 'oak');
    const err = thrown(() => DiagramSpecSchema.parse(s.data));
    expect(s.diagnose(err)).toEqual([{ line: 5, col: 17, endCol: 22, message: expect.stringContaining('tecnología desconocida: "nopes"'), path: 'nodes.1.tech' }]);
  });

  it('places a render error on the first line where the quoted name is a whole word', () => {
    const text = 'flow\n\nfantasmas "x"\na -> fantasma\n';
    const [d] = loadSource(text, 'oak').diagnose(new Error('Conexión a → fantasma: no existe el nodo "fantasma".'));
    expect(d).toEqual({ line: 4, col: 6, endCol: 14, message: 'Conexión a → fantasma: no existe el nodo "fantasma".', path: '' });
  });

  it('ignores matches that are part of a dotted or dashed name', () => {
    const [d] = loadSource('flow\nx.db -> db-2\ndb\n', 'oak').diagnose(new Error('no existe "db"'));
    expect(d?.line).toBe(3);
  });

  it('falls back to line 1 for non-Error values', () => {
    expect(loadSource(OAK_DANGLING, 'oak').diagnose('raro')).toEqual([{ line: 1, col: 1, endCol: 2, message: 'raro', path: '' }]);
  });
});

describe('loadSource imported formats', () => {
  it('imports Mermaid into spec input', () => {
    const s = loadSource('flowchart LR\n  A --> B\n', 'mermaid');
    expect(s.errors).toEqual([]);
    expect(parseDiagram(s.data)).toMatchObject({ type: 'flow', edges: [{ from: 'A', to: 'B' }] });
  });

  it('passes the importer losses through', () => {
    const s = loadSource('flowchart LR\n  classDef foo filter:blur(2px)\n  A --> B\n  click A "http://x"\n', 'mermaid');
    expect(s.losses.length).toBeGreaterThanOrEqual(2);
    expect(s.losses.join('\n')).toMatch(/click/);
  });

  it('turns an importer exception into a diagnostic placed on the quoted word', () => {
    const s = loadSource('\nnotadiagram here\n', 'mermaid');
    expect(s.data).toBeUndefined();
    expect(s.errors).toHaveLength(1);
    expect(s.errors[0]).toMatchObject({ line: 2, col: 1, path: '' });
    expect(s.errors[0]?.message).toMatch(/^Mermaid: /);
  });

  it('keeps errors at line 1 for Structurizr models without elements', () => {
    const s = loadSource('workspace {', 'structurizr');
    expect(s.errors).toEqual([{ line: 1, col: 1, endCol: 2, message: 'Structurizr: el modelo no tiene elementos.', path: '' }]);
  });

  it('reports ZodError issues at line 1 with their path', () => {
    const s = loadSource('x -> y\n', 'd2');
    const err = thrown(() => DiagramSpecSchema.parse({ type: 'flow', nodes: [{ id: 'con espacio' }], edges: [] }));
    expect(s.diagnose(err)).toEqual([{ line: 1, col: 1, endCol: 2, message: 'id: solo letras, números, _ . -', path: 'nodes.0.id' }]);
  });

  it('places render errors from imported text on the line that names the node', () => {
    const [d] = loadSource('a -> b\nb -> zeta\n', 'd2').diagnose(new Error('no existe el nodo "zeta"'));
    expect(d).toMatchObject({ line: 2, col: 6, endCol: 10 });
  });
});

describe('readSource', () => {
  let dir: TempDir;
  beforeAll(() => {
    dir = tempDir();
  });
  afterAll(() => dir.remove());

  it('reads a .json file', () => {
    const file = dir.file('ok.json', '{ "type": "flow", "nodes": [{ "id": "a" }], "edges": [] }');
    const src = readSource(file);
    expect(src.losses).toEqual([]);
    expect(src.check(parseDiagram).type).toBe('flow');
  });

  it('reads a .oak file and a Mermaid file', () => {
    expect(readSource(dir.file('ok.oak', OAK_DANGLING)).data).toMatchObject({ type: 'flow' });
    expect(readSource(dir.file('ok.mmd', 'flowchart TD\n  A --> B\n')).data).toMatchObject({ type: 'flow', direction: 'down' });
  });

  it('sniffs the format of a file with an unknown extension', () => {
    expect(readSource(dir.file('pegado.txt', 'sequenceDiagram\n  A->>B: hola\n')).data).toMatchObject({ type: 'sequence' });
    expect(readSource(dir.file('pegado2.txt', '{ "type": "chart" }')).data).toEqual({ type: 'chart' });
  });

  it('throws a SourceError formatted as file:line:col for syntax errors', () => {
    const file = dir.file('roto.json', '{\n  "type": "flow"\n  "nodes": []\n}');
    const err = sourceError(() => readSource(file));
    expect(err.message).toBe(`${file}:3:3  JSON: falta ","`);
    expect(err.diagnostics).toHaveLength(1);
  });

  it('check() returns the work result when it succeeds', () => {
    const src = readSource(dir.file('valor.json', '{ "n": 3 }'));
    expect(src.check((d) => JSON.stringify(d))).toBe('{"n":3}');
  });

  it('check() rethrows validation errors as a SourceError with path and line', () => {
    const file = dir.file('mal-id.json', JSON_BAD_ID);
    const err = sourceError(() => readSource(file).check(parseDiagram));
    expect(err.message).toBe(`${file}:5:7  nodes.1.id: id: solo letras, números, _ . -`);
    expect(err.diagnostics[0]?.path).toBe('nodes.1.id');
  });

  it('check() places a .oak render error on the line that names the missing node', () => {
    const file = dir.file('colgante.oak', OAK_DANGLING);
    const src = readSource(file);
    const err = sourceError(() =>
      src.check(() => {
        throw new Error('Conexión a → fantasma: no existe el nodo "fantasma".');
      }),
    );
    expect(err.message).toBe(`${file}:6:6  Conexión a → fantasma: no existe el nodo "fantasma".`);
  });

  it('joins several diagnostics with new lines', () => {
    const file = dir.file('dos.json', '{\n  "type": "flow",\n  "nodes": [{ "id": "a b" }, { "id": "c d" }],\n  "edges": []\n}');
    const lines = sourceError(() => readSource(file).check(parseDiagram)).message.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines.every((l) => l.startsWith(`${file}:3:`))).toBe(true);
  });

  it('reads a JSON file saved with a UTF-8 BOM', () => {
    const file = dir.file('bom.json', '﻿{ "type": "flow", "nodes": [{ "id": "a" }], "edges": [] }');
    expect(readSource(file).data).toMatchObject({ type: 'flow' });
  });

  it('throws when the file does not exist', () => {
    expect(() => readSource(`${dir.path}/no-existe.json`)).toThrow(/ENOENT/);
  });
});

describe('an import that the engine would not draw', () => {
  it.each<[string, string, SourceFormat, number, string]>([
    ['a date that does not exist', 'gantt\n  dateFormat YYYY-MM-DD\n  section Work\n  First :a, 2024-13-45, 3d\n', 'mermaid', 4, '2024-13-45'],
    ['a branch that does not exist', 'gitGraph\n  commit\n  checkout nope\n', 'mermaid', 3, 'nope'],
    ['a repeated task', 'gantt\n  First :a, 2024-01-05, 1d\n  Second :a, 2024-01-06, 1d\n', 'mermaid', 2, '"a"'],
  ])('is not saved as good with %s', (_name, text, from, line, word) => {
    const loaded = loadSource(text, from);
    expect(loaded.errors).toEqual([expect.objectContaining({ line, message: expect.stringContaining(word) })]);
    for (const to of ['json', 'oak', 'mermaid'] as const) expect(() => convertSource({ text, from, to }), to).toThrow(word);
  });

  it('still warns, and goes on, about what it only cannot carry over', () => {
    const { errors, losses } = loadSource('flowchart LR\n  A --> B\n  click A "http://x"\n  what is this\n', 'mermaid');
    expect(errors).toEqual([]);
    expect(losses.length).toBeGreaterThan(0);
  });

  it('leaves the files of the person as they are', () => {
    const text = '{ "type": "flow", "nodes": [{ "id": "a" }], "edges": [{ "from": "a", "to": "gone" }] }';
    expect(loadSource(text, 'json').errors).toEqual([]);
    expect(convertSource({ text, from: 'json', to: 'oak' }).text).toContain('gone');
  });
});

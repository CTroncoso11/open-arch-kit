import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { DiagramSpecSchema, type ArchSpec, type ArchZone, type DiagramSpec } from 'oak-format/engine/types.js';
import { detect } from '../detect.js';
import { toSql } from '../to-sql/index.js';
import { importD2, techFromIconUrl } from './index.js';
import { structureProblems } from '../invariants.js';

const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'd2');

function load(text: string): { spec: DiagramSpec; losses: string[] } {
  const { data, losses } = importD2(text);
  const parsed = DiagramSpecSchema.safeParse(data);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues));
  expect(structureProblems(parsed.data)).toEqual([]);
  return { spec: parsed.data, losses };
}

const fixture = (name: string): { spec: DiagramSpec; losses: string[] } => load(readFileSync(join(FIXTURES, name), 'utf8'));

function arch(spec: DiagramSpec): ArchSpec {
  if (spec.type !== 'architecture') throw new Error(`se esperaba architecture, llegó ${spec.type}`);
  return spec;
}

function zone(zones: ArchZone[], id: string): ArchZone {
  for (const z of zones) {
    if (z.id === id) return z;
    const inner = z.zones.length > 0 ? zone(z.zones, id) : undefined;
    if (inner) return inner;
  }
  throw new Error(`no existe la zona ${id}`);
}

describe('D2 → architecture', () => {
  it('nests containers as zones, guesses technologies and keeps edge kinds', () => {
    const { spec, losses } = fixture('aws-containers.d2');
    const a = arch(spec);
    expect(a.direction).toBe('right');
    expect(a.nodes.map((n) => n.id)).toEqual(['user', 'logs']);
    expect(a.nodes.find((n) => n.id === 'logs')?.icon).toBe('si:datadog');
    const aws = zone(a.zones, 'aws');
    expect(aws.title).toBe('AWS us-east-1');
    expect(aws.zones.map((z) => z.id)).toEqual(['edge', 'app']);
    expect(aws.nodes.map((n) => n.id)).toEqual(['queue']);
    const app = zone(a.zones, 'app');
    expect(app.nodes.map((n) => [n.id, n.title])).toEqual([
      ['api', 'orders-api'],
      ['worker', 'Lambda notificar'],
      ['db', 'Aurora PostgreSQL'],
      ['cache', 'Redis'],
    ]);
    expect(zone(a.zones, 'edge').nodes.map((n) => n.icon)).toEqual(['cloud:aws-cloudfront', 'cloud:aws-waf']);
    expect(app.nodes.find((n) => n.id === 'db')?.icon).toBe('si:postgresql');
    expect(app.nodes.find((n) => n.id === 'cache')?.icon).toBe('si:redis');
    expect(a.edges).toEqual(
      expect.arrayContaining([
        { from: 'api', to: 'db', label: 'SQL · TLS', kind: 'flow' },
        { from: 'api', to: 'cache', kind: 'both' },
        { from: 'worker', to: 'api', kind: 'plain' },
        { from: 'waf', to: 'api', label: 'HTTPS', kind: 'flow' },
        { from: 'user', to: 'cdn', label: 'HTTPS', kind: 'flow' },
        { from: 'api', to: 'logs', label: 'trazas', kind: 'ret' },
      ]),
    );
    expect(losses).toContain('Conexión hacia el grupo "app" redirigida a su primer nodo "api".');
  });

  it('recognises product names and shapes', () => {
    const a = arch(fixture('gcp-platform.d2').spec);
    const gcp = zone(a.zones, 'gcp');
    expect(gcp.nodes.map((n) => [n.id, n.icon])).toEqual([
      ['run', 'cloud:gcp-cloudrun'],
      ['sql', 'cloud:gcp-cloudsql'],
      ['topic', 'cloud:gcp-pubsub'],
      ['bq', 'cloud:gcp-bigquery'],
    ]);
    expect(zone(a.zones, 'store').nodes.find((n) => n.id === 'scale')?.icon).toBe('file');
    expect(a.nodes.map((n) => n.id)).toEqual(['ERP_SAP', 'mobile']);
    expect(a.edges).toContainEqual({ from: 'ERP_SAP', to: 'run', label: 'maestros', kind: 'flow' });
    expect(a.edges).toContainEqual({ from: 'mobile', to: 'run', kind: 'flow' });
  });

  it('reports what it drops: styles, classes, vars, layers, globs, links, tooltips', () => {
    const { spec, losses } = fixture('classes-styles.d2');
    const a = arch(spec);
    expect(a.title).toBe('Plataforma de datos');
    expect(a.direction).toBe('right');
    expect(a.nodes.map((n) => [n.id, n.icon])).toEqual([
      ['ingest', 'gear'],
      ['lake', 'db'],
    ]);
    expect(losses).toEqual(
      expect.arrayContaining([
        'D2: de cada texto en Markdown o código se conservó solo la primera línea.',
        'D2: los estilos (style.*) no se importan.',
        'D2: las puntas de flecha propias no se conservan.',
        'D2: la propiedad "tooltip" de una forma no se importa.',
        'D2: la propiedad "link" de una forma no se importa.',
        'D2: solo se importa el diagrama principal; el contenido de "layers" quedó fuera.',
        'D2: las reglas con comodines (*) no se aplican.',
        'D2: las líneas que modifican una conexión ya escrita, como (a -> b)[0], no tienen efecto.',
        'D2: aquí no se puede dibujar hacia "left", por eso el diagrama va hacia "right".',
      ]),
    );
  });

  it('reads connection forms: chains, reverse, labels per chain, underscores and quoted keys', () => {
    const a = arch(
      load(`
a -> b -> c: paso
d <- c
"x.y": Con punto
x.y -> "x.y"
grupo: {
  hijo
  _.a -> hijo
}
`).spec,
    );
    expect(a.edges).toEqual([
      { from: 'a', to: 'b', label: 'paso', kind: 'flow' },
      { from: 'b', to: 'c', label: 'paso', kind: 'flow' },
      { from: 'c', to: 'd', kind: 'flow' },
      { from: 'y', to: 'x.y', kind: 'flow' },
      { from: 'a', to: 'hijo', kind: 'flow' },
    ]);
    expect(a.nodes.find((n) => n.id === 'x.y')?.title).toBe('Con punto');
    expect(zone(a.zones, 'x').nodes.map((n) => n.id)).toEqual(['y']);
  });

  it('treats keys case-insensitively and a childless container as a node', () => {
    const a = arch(load('API -> db\napi: {}\nDB: Base de datos').spec);
    expect(a.zones).toEqual([]);
    expect(a.nodes.map((n) => [n.id, n.title])).toEqual([
      ['API', 'API'],
      ['db', 'Base de datos'],
    ]);
  });

  it('maps icon URLs from the D2 icon packs to catalog keys', () => {
    expect(techFromIconUrl('https://icons.terrastruct.com/aws%2FDatabase%2FAmazon-RDS.svg')).toBe('aws.rds');
    expect(techFromIconUrl('https://icons.d2lang.com/gcp%2FProducts%20and%20services%2FCompute%2FCloud%20Run.svg')).toBe('gcp.cloudrun');
    expect(techFromIconUrl('https://icons.terrastruct.com/dev%2Fpostgresql.svg')).toBe('postgres');
    expect(techFromIconUrl('https://example.com/unknown.png')).toBeUndefined();
  });

  it('throws on an empty diagram', () => {
    expect(() => importD2('# solo un comentario\n')).toThrow('D2: no hay ninguna forma para importar. Escribe al menos una, por ejemplo "a -> b".');
  });
});

describe('D2 → flow, er and sequence', () => {
  it('uses flow when there are decisions and no infrastructure shapes', () => {
    const { spec, losses } = fixture('flow-decision.d2');
    if (spec.type !== 'flow') throw new Error(spec.type);
    expect(spec.direction).toBe('down');
    expect(spec.nodes.map((n) => [n.id, n.kind])).toEqual([
      ['start', 'start'],
      ['recv', 'action'],
      ['valid', 'decision'],
      ['invoice', 'action'],
      ['fraud', 'decision'],
      ['done', 'end'],
      ['reject', 'action'],
    ]);
    expect(spec.lanes).toEqual([
      { id: 'intake', title: 'Recepción', nodes: ['recv', 'valid'] },
      { id: 'billing', title: 'Facturación', nodes: ['invoice', 'fraud'] },
    ]);
    expect(spec.edges).toContainEqual({ from: 'valid', to: 'fraud', label: 'sí', kind: 'flow' });
    expect(losses).toEqual(['Dentro de "Facturación", los elementos quedaron juntos en un solo nivel, sin sus subcontenedores.']);
  });

  it('turns sql_table shapes into an ER diagram', () => {
    const { spec, losses } = fixture('tables.d2');
    if (spec.type !== 'er') throw new Error(spec.type);
    expect(spec.entities.map((e) => e.id)).toEqual(['users', 'orders']);
    expect(spec.entities[0]?.label).toBe('Usuarios');
    expect(spec.entities[0]?.columns).toEqual([
      { name: 'id', type: 'int', key: 'pk' },
      { name: 'email', type: 'varchar(255)', key: 'uk' },
      { name: 'name', type: 'text' },
    ]);
    expect(spec.entities[1]?.columns[2]).toEqual({ name: 'total', type: 'decimal(10,2)' });
    expect(spec.relations.map((r) => [r.from, r.to, r.label])).toEqual([
      ['users', 'orders', 'realiza'],
      ['orders', 'users', undefined],
    ]);
    expect(spec.relations[1]?.toColumns).toEqual(['id']);
    expect(losses).not.toContain('D2: una conexión hacia una columna ahora llega a la tabla completa.');
  });

  it('reads sequence_diagram roots as sequence specs', () => {
    const { spec, losses } = fixture('sequence.d2');
    if (spec.type !== 'sequence') throw new Error(spec.type);
    expect(spec.participants.map((p) => [p.id, p.label, p.kind])).toEqual([
      ['alice', 'Alice', 'actor'],
      ['api', 'API', 'participant'],
      ['db', 'Base', 'database'],
    ]);
    expect(spec.steps).toEqual([
      { from: 'alice', to: 'api', label: 'GET /pedidos', kind: 'sync' },
      { from: 'api', to: 'db', label: 'SELECT', kind: 'sync' },
      { from: 'db', to: 'api', label: 'filas', kind: 'reply' },
      { note: 'cachea 60 s', over: ['api'], side: 'over' },
      { from: 'api', to: 'db', label: 'SELECT de nuevo', kind: 'sync' },
      { from: 'api', to: 'alice', label: '200 OK', kind: 'reply' },
    ]);
    expect(losses).toEqual(['D2: los mensajes agrupados en la secuencia quedaron sueltos, sin el grupo.']);
  });
});

describe('D2 text', () => {
  const titles = (text: string): string[] => arch(load(text).spec).nodes.map((n) => n.title);

  it('skips comments, also one that nobody closes', () => {
    expect(titles('# x\na # y\n""" b\nc """ d\ne: 1#2 # z\n""" f\ng')).toEqual(['a', 'd', '1#2']);
  });

  it('ends a statement at a semicolon and joins a line that ends in a backslash', () => {
    const a = arch(load('a: one \\\n  two; b\nb -> \\\n  a: go').spec);
    expect(a.nodes.map((n) => n.title)).toEqual(['one two', 'b']);
    expect(a.edges).toEqual([{ from: 'b', to: 'a', label: 'go', kind: 'flow' }]);
  });

  it('keeps hyphens, inner spaces and quotes in the middle of a name', () => {
    expect(titles("load-balancer us-east\nMarta's desk lamp : Lamp\n x  y ")).toEqual(['load-balancer us-east', 'Lamp', 'x  y']);
  });

  it('solves escapes in quotes and line breaks in plain text', () => {
    expect(titles('a: "say \\"hi\\"\\nnow"\nb: \'it\\\'s\'\nc: up\\ndown')).toEqual(['say "hi" now', "it's", 'up down']);
  });

  it('ends open quotes with their line and says which line it was', () => {
    const { spec, losses } = load('ok\n\na: "no end\nb: \'fine\'\n"c d\ne');
    expect(arch(spec).nodes.map((n) => n.title)).toEqual(['ok', 'no end', 'fine', 'c d', 'e']);
    expect(losses).toEqual(['Línea 3: faltan las comillas de cierre, así que el texto termina donde acaba la línea.', 'Línea 5: faltan las comillas de cierre, así que el texto termina donde acaba la línea.']);
  });

  it('closes a block string with as many pipes as opened it', () => {
    const { spec, losses } = load('a: ||md\n\n > ## The `x | y` of _my_id_\n more\n|| {shape: page}\nb: |go');
    expect(arch(spec).nodes.map((n) => [n.title, n.icon])).toEqual([['The x | y of my_id', 'file'], ['b', undefined]]);
    expect(losses).toContain('D2: de cada texto en Markdown o código se conservó solo la primera línea. (2 veces)');
  });

  it('accepts 200 blocks, one inside the other, and no more', () => {
    const nested = (depth: number): string => 'a: {'.repeat(depth) + 'b' + '}'.repeat(depth);
    expect(() => importD2(nested(200))).not.toThrow();
    expect(() => importD2(nested(201))).toThrow('D2: el archivo supera los 200 niveles de bloques, uno dentro de otro. Reduce el anidamiento.');
  });

  it('skips the block of a reference to a connection', () => {
    const { spec, losses } = load('a -> b\n(a -> b)[0]: {\n  style.stroke: red\n  c\n}\nd');
    expect(arch(spec).nodes.map((n) => n.id)).toEqual(['a', 'b', 'd']);
    expect(losses).toEqual(['D2: las líneas que modifican una conexión ya escrita, como (a -> b)[0], no tienen efecto.']);
  });

  it('goes on after a line that it cannot read', () => {
    expect(titles('a\n->\n: x\n<- \n{}\nb')).toEqual(['a', 'b']);
  });

  it('finishes with an array and a block that nobody closes', () => {
    expect(titles('a: [x; "y"\n-> b')).toHaveLength(1);
    expect(titles('a: Text {')).toEqual(['Text']);
  });

  it('reads any line ends', () => {
    expect(titles('a\r\nb: B\rc\n')).toEqual(['a', 'B', 'c']);
  });
});

describe('D2 texts that were read as boxes', () => {
  it('puts the value of each variable, also inside another one, and keeps those that nobody defined', () => {
    const { spec, losses } = load(`
vars: {
  name: Orders
  env: {short: prd}
  full: "\${name} (\${env.short})"
}
api: \${full} API {shape: \${form}}
raw: '\${name}'
db: \${missing}
api -> db: \${NAME}
vars.form: cylinder
`);
    const a = arch(spec);
    expect(a.zones).toEqual([]);
    expect(a.nodes.map((n) => [n.id, n.title, n.icon])).toEqual([['api', 'Orders (prd) API', 'db'], ['raw', '${name}', undefined], ['db', '${missing}', undefined]]);
    expect(a.edges).toEqual([{ from: 'api', to: 'db', label: 'Orders', kind: 'flow' }]);
    expect(losses).toEqual(['D2: la variable "missing" se usa pero no está definida, así que su texto quedó como estaba.']);
  });

  it('stops variables that use themselves or that grow without end', () => {
    expect(arch(load('vars: {a: x${b}; b: y${a}}\nn: ${a}').spec).nodes[0]?.title).toBe('xy${a}');
    const bomb = Array.from({ length: 40 }, (_, i) => `v${i + 1}: \${v${i}}\${v${i}}`).join('; ');
    expect(() => importD2(`vars: {v0: ${'long'.repeat(20)}; ${bomb}}\nn: \${v40}`)).toThrow();
  });

  it('says that the fields of a spread and the setup of D2 stay out', () => {
    const { spec, losses } = load('vars: {d2-config: {theme-id: 4}; base: {x: 1}}\na: {\n  ...${base}\n}');
    expect(arch(spec).nodes.map((n) => n.id)).toEqual(['a']);
    expect(losses).toEqual(['D2: el diagrama no admite la propiedad "d2-config"; se ignoró.', 'D2: un grupo de variables puesto con ... no se copia. Escribe sus campos directamente.']);
  });

  it('reads code with pipes when the fence has another mark, and a title after a single pipe', () => {
    const text = 'x: |`ts\nif (a || b) { run() }\nconst c = 1 | 2\n`|\ny: |# Title|\nx -> y';
    expect(arch(load(text).spec).nodes.map((n) => n.title)).toEqual(['if (a || b) { run() }', 'Title']);
    expect(detect(text)).toBe('d2');
  });

  it.each([['-->', 'flow', 'a', 'b'], ['<--', 'flow', 'b', 'a'], ['<---->', 'both', 'a', 'b'], ['----', 'plain', 'a', 'b']])('reads the long arrow %s', (op, kind, from, to) => {
    const a = arch(load(`a ${op} b`).spec);
    expect(a.nodes.map((n) => n.id)).toEqual(['a', 'b']);
    expect(a.edges).toEqual([{ from, to, kind }]);
  });
});

describe('D2 classes and tables', () => {
  const MEMBERS = 'shape: class\n  +id: int\n  \\#name: string\n  "find(id: int)": User\n  save()';

  it('turns a drawing of classes into a class diagram', () => {
    const { spec, losses } = load(`direction: right\nUser: {\n  ${MEMBERS}\n}\nAdmin.shape: class\nAdmin -> User: is\nUser.+id -- Admin: {style.stroke-dash: 3}`);
    if (spec.type !== 'class') throw new Error(spec.type);
    expect(spec.classes).toEqual([{ id: 'User', attributes: ['+id: int', '#name: string'], methods: ['find(id: int): User', 'save()'] }, { id: 'Admin', attributes: [], methods: [] }]);
    expect(spec.relations).toEqual([{ from: 'Admin', to: 'User', kind: 'association', label: 'is' }, { from: 'User', to: 'Admin', kind: 'dependency' }]);
    expect(spec.direction).toBe('right');
    expect(losses).toEqual(['D2: una conexión hacia un miembro ahora llega a la clase completa.']);
  });

  it('writes the members of a class among other boxes inside its box', () => {
    const a = arch(load(`User: {\n  ${MEMBERS}\n}\napi -> User`).spec);
    expect(a.zones).toEqual([]);
    expect(a.nodes.find((n) => n.id === 'User')?.lines).toEqual(['+id: int', '#name: string', 'find(id: int): User', 'save()']);
  });

  it('keeps a table that refers to itself, with its columns', () => {
    const { spec, losses } = load('direction: down\nemp: {\n  shape: sql_table\n  id: int {constraint: [primary_key; unique]}\n  boss: int\n}\nemp.boss -> emp.id');
    if (spec.type !== 'er') throw new Error(spec.type);
    expect(spec.direction).toBe('down');
    expect(spec.relations).toEqual([expect.objectContaining({ from: 'emp', to: 'emp', fromCard: 'zero-many', toCard: 'one', fromColumns: ['boss'], toColumns: ['id'] })]);
    expect(losses).toEqual(['Columna id: varias claves (PK, UK); se conservó PK.', 'D2 no define cardinalidad, así que cada relación quedó como uno a muchos. Revísalas.']);
    expect(toSql(spec, 'sqlite').text).toContain('FOREIGN KEY ("boss") REFERENCES "emp" ("id")');
  });
});

describe('D2 shapes and connections', () => {
  it('takes away a shape that becomes null, with its connections', () => {
    const { spec, losses } = load('a -> c.d -> b\na -> b\nc: null\nb: "null"\nnever: null');
    expect(arch(spec)).toMatchObject({ zones: [], nodes: [{ id: 'a' }, { id: 'b', title: 'null' }], edges: [{ from: 'a', to: 'b' }] });
    expect(losses).toEqual([]);
  });

  it('keeps the dash of links with two arrows or none', () => {
    const edges = arch(load('a <-> b: {style.stroke-dash: 3}\na -- b: {style.stroke-dash: 3}').spec).edges;
    expect(edges.map((e) => [e.kind, e.line])).toEqual([['both', 'dashed'], ['plain', 'dashed']]);
  });

  it('takes no word of the language for a shape', () => {
    expect(arch(load('a: {shape: constructor}').spec).nodes[0]?.icon).toBeUndefined();
  });

  it('sends the messages before a group to the participants that it names', () => {
    const { spec, losses } = load('shape: sequence_diagram\ndirection: right\ng.x -> a: first\ng: {\n  a -> b: second\n}');
    if (spec.type !== 'sequence') throw new Error(spec.type);
    expect(spec.participants.map((p) => p.id).sort()).toEqual(['a', 'b', 'x']);
    expect(spec.steps).toMatchObject([{ from: 'x', to: 'a', label: 'first' }, { from: 'a', to: 'b', label: 'second' }]);
    expect(losses).toEqual(['D2: los mensajes agrupados en la secuencia quedaron sueltos, sin el grupo.', 'D2: una secuencia siempre va de arriba hacia abajo, así que se ignoró su dirección.']);
  });

  it('takes quoted keywords, wildcards and underscores as names', () => {
    const a = arch(load('"shape" -> \'*\'\ng: {\n  "_": Down\n}').spec);
    expect(a.nodes.map((n) => n.title)).toEqual(['shape', '*']);
    expect(zone(a.zones, 'g').nodes.map((n) => n.title)).toEqual(['Down']);
  });

  it('keeps style words as names outside a style', () => {
    expect(arch(load('shadow: Shadow IT -> x\nfont -> bold').spec).nodes.map((n) => n.id)).toEqual(['shadow', 'font', 'bold']);
  });

  it('leaves out what goes above the diagram', () => {
    const { spec, losses } = load('a: {\n  _._.b\n  _._.c -> d\n  _.e\n}');
    expect(arch(spec).nodes.map((n) => n.id)).toEqual(['a', 'e']);
    expect(losses).toEqual(['D2: falta una declaración porque "_" apunta más arriba del diagrama.', 'D2: falta una conexión porque "_" apunta más arriba del diagrama.']);
  });

  it('adds up the classes of a list and the definitions of a class, and stops a class that names itself', () => {
    const { spec, losses } = load('classes: {\n  Store: {shape: cylinder; class: store}\n}\nclasses.store.icon: https://icons.terrastruct.com/dev%2Fpostgresql.svg\na.class: [store; other]');
    expect(arch(spec).nodes.map((n) => n.icon)).toEqual(['si:postgresql']);
    expect(losses).toEqual(['D2: la clase "other" se usa pero no está definida, así que no cambia nada.']);
  });

  it('does not take the place of a label for the label, nor null for a text', () => {
    const { spec, losses } = load('a: Text\na.label.near: top-left\na.label: Other\na.icon: null\na.label: null');
    expect(arch(spec).nodes.map((n) => n.title)).toEqual(['Other']);
    expect(losses).toEqual(['D2: la propiedad "label.near" de una forma no se importa.']);
  });

  it('gives the label and the dash of a chain to each of its links', () => {
    const { spec, losses } = load('a -> b <- c: {\n  label: x\n  style: {stroke-dash: 3; stroke: red}\n  source-arrowhead.shape: diamond\n  opacity: 1\n}');
    expect(arch(spec).edges).toEqual([
      { from: 'a', to: 'b', label: 'x', kind: 'ret' },
      { from: 'c', to: 'b', label: 'x', kind: 'ret' },
    ]);
    expect(losses).toEqual(['D2: los estilos (style.*) no se importan.', 'D2: las puntas de flecha propias no se conservan.', 'D2: la conexión perdió "opacity", una propiedad que no se importa.']);
  });

  it('notes the file imports and keeps the shape that has one', () => {
    const { spec, losses } = load('...@base\n@more\na: @part\nvars: @vars\n"@me"');
    expect(arch(spec).nodes.map((n) => n.title)).toEqual(['a', '@me']);
    expect(losses).toEqual(['D2: no se leen otros archivos (@archivo). Copia su contenido en este texto. (4 veces)']);
  });

  it('takes the first known constraint of a column', () => {
    const { spec } = load('t: {\n  shape: sql_table\n  a: int {constraint: [other; UNQ; primary_key]}\n  b.constraint: fk\n  c: int {constraint: constructor}\n}');
    if (spec.type !== 'er') throw new Error(spec.type);
    expect(spec.entities[0]?.columns).toEqual([{ name: 'a', type: 'int', key: 'uk' }, { name: 'b', key: 'fk' }, { name: 'c', type: 'int' }]);
  });

  it('joins tables by columns, also by those that are written only there', () => {
    const { spec, losses } = load('a.x -> b.y.z\na.shape: sql_table\nb.shape: sql_table');
    if (spec.type !== 'er') throw new Error(spec.type);
    expect(spec.entities.map((e) => [e.id, e.columns])).toEqual([['a', [{ name: 'x' }]], ['b', [{ name: 'y' }]]]);
    expect(spec.relations.map((r) => [r.from, r.to])).toEqual([['a', 'b']]);
    expect(spec.relations[0]).toMatchObject({ fromColumns: ['x'], toColumns: ['y'] });
    expect(losses).not.toContain('D2: una conexión hacia una columna ahora llega a la tabla completa.');
    expect(load('a.x -> b\na.shape: sql_table\nb.shape: sql_table').losses).toContain('D2: una conexión hacia una columna ahora llega a la tabla completa.');
  });

  it('sends the messages of a span to its participant, one way only', () => {
    const { spec, losses } = load('shape: sequence_diagram\na.span <-> b: hi\na.note: Wait\nb <- a.span.deep\nq.shape: queue\nin.shape: sequence_diagram');
    if (spec.type !== 'sequence') throw new Error(spec.type);
    expect(spec.participants.map((p) => [p.id, p.kind])).toEqual([['a', 'participant'], ['b', 'participant'], ['q', 'queue'], ['in', 'participant']]);
    expect(spec.steps).toEqual([
      { from: 'a', to: 'b', label: 'hi', kind: 'sync' },
      { note: 'Wait', over: ['a'], side: 'over' },
      { from: 'a', to: 'b', kind: 'sync' },
    ]);
    expect(losses).toEqual([
      'D2: "in" es una secuencia dentro de otro diagrama, así que quedó como un grupo.',
      'D2: las activaciones (spans) no se conservan; sus mensajes van directo al participante. (2 veces)',
      'D2: un mensaje con flecha en ambos sentidos quedó con un solo sentido.',
    ]);
  });

  const twoTables = (users: string, orders: string, edge: string) => {
    const { spec } = load(`users: {shape: sql_table; ${users}}\norders: {shape: sql_table; ${orders}}\n${edge}`);
    if (spec.type !== 'er') throw new Error(spec.type);
    const db = new DatabaseSync(':memory:');
    db.exec(toSql(spec, 'sqlite').text);
    const row = db.prepare("SELECT m.name AS child, k.\"table\" AS parent, k.\"from\" AS held, k.\"to\" AS target FROM sqlite_master m, pragma_foreign_key_list(m.name) k").all();
    // A key to a column that is not unique only fails when it is used.
    db.exec('PRAGMA foreign_keys = ON; DELETE FROM users; DELETE FROM orders');
    db.close();
    return { keys: row.map((k) => `${String(k.child)}.${String(k.held)} -> ${String(k.parent)}.${String(k.target)}`), relation: spec.relations[0] };
  };
  const PK = '{constraint: primary_key}';
  const FK = '{constraint: foreign_key}';
  const UQ = '{constraint: unique}';

  it.each([
    ['a table without keys', 'id: int; name: text', `id: int; user_id: int ${FK}`, 'orders.user_id -> users.id', 'orders.user_id -> users.id', false],
    ['no words at all', 'id: int', 'user_id: int', 'orders.user_id -> users.id', 'orders.user_id -> users.id', false],
    ['a unique column', `id: int ${PK}; code: int ${UQ}`, `id: int ${PK}; user_code: int`, 'orders.user_code -> users.code', 'orders.user_code -> users.code', false],
    ['two primary keys', `id: int ${PK}`, `id: int ${PK}`, 'orders.id -> users.id', 'orders.id -> users.id', true],
    ['a primary key that is also foreign', `id: int ${PK}`, 'id: int {constraint: [primary_key; foreign_key]}', 'users.id -> orders.id', 'orders.id -> users.id', true],
    ['a foreign key that is unique', `id: int ${PK}`, 'user_id: int {constraint: [foreign_key; unique]}', 'orders.user_id -> users.id', 'orders.user_id -> users.id', true],
    ['an arrow drawn from the key', `id: int ${PK}`, `id: int ${PK}; user_id: int ${FK}`, 'users.id -> orders.user_id', 'orders.user_id -> users.id', false],
    ['an arrow drawn backwards', 'id: int', 'user_id: int', 'users.id <- orders.user_id', 'orders.user_id -> users.id', false],
    ['one column of a key of two', `id: int ${PK}`, `user_id: int ${PK}; line: int ${PK}`, 'orders.user_id -> users.id', 'orders.user_id -> users.id', false],
  ])('gives the foreign key to its own table: %s', (_name, users, orders, edge, expected, isOneToOne) => {
    const { keys, relation } = twoTables(users, orders, edge);
    expect(keys).toEqual([expected]);
    expect([relation?.fromCard, relation?.toCard].includes('zero-one')).toBe(isOneToOne);
  });

  it.each([
    ['block strings that look like a fence', 'a: |!'.repeat(40_000)],
    ['block strings with a mark', 'a:|#x|\n'.repeat(30_000)],
    ['shapes that go away', 'x->y\n'.repeat(20_000) + 'a->x\na:null\n'.repeat(8_000)],
    ['groups of a sequence', `shape: sequence_diagram\n${'a->b\n'.repeat(20_000)}${Array.from({ length: 5000 }, (_, i) => `a->g${i}.b\ng${i}: {a->b}\n`).join('')}`],
  ])('answers at once to many %s', (_name, text) => {
    const start = performance.now();
    importD2(text);
    expect(performance.now() - start).toBeLessThan(2500);
  });
});

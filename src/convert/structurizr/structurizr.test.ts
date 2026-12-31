import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DiagramSpecSchema, type ArchSpec, type ArchZone } from 'oak-format/engine/types.js';
import { structureProblems } from '../invariants.js';
import { importStructurizr } from './index.js';
import { readStatements, type StStatement } from './syntax.js';

const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'structurizr');

function load(text: string): { spec: ArchSpec; losses: string[] } {
  const { data, losses } = importStructurizr(text);
  const parsed = DiagramSpecSchema.safeParse(data);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues));
  expect(structureProblems(parsed.data)).toEqual([]);
  if (parsed.data.type !== 'architecture') throw new Error(parsed.data.type);
  return { spec: parsed.data, losses };
}

const fixture = (name: string): { spec: ArchSpec; losses: string[] } => load(readFileSync(join(FIXTURES, name), 'utf8'));

function zone(zones: ArchZone[], id: string): ArchZone {
  for (const z of zones) {
    if (z.id === id) return z;
    const inner = z.zones.length > 0 ? zone(z.zones, id) : undefined;
    if (inner) return inner;
  }
  throw new Error(`no existe la zona ${id}`);
}

const edgeList = (spec: ArchSpec): string[] => spec.edges.map((e) => `${e.from}>${e.to}${e.label ? `:${e.label}` : ''}`);

describe('Structurizr syntax', () => {
  it('reads strings, comments, blocks and arrows without spaces', () => {
    const statements = readStatements('a = person "Ana" // comentario\n/* bloque\n */ b = softwareSystem "B" {\n  a->b "usa"\n}\n# fin');
    expect(statements.map((s) => s.tokens.map((t) => t.value))).toEqual([
      ['a', '=', 'person', 'Ana'],
      ['b', '=', 'softwareSystem', 'B'],
    ]);
    expect(statements[1]?.children[0]?.tokens.map((t) => t.value)).toEqual(['a', '->', 'b', 'usa']);
  });

  /** A statement as text: its line, its tokens (the strings as JSON), and its block. */
  const outline = (list: readonly StStatement[]): string[] =>
    list.map((s) => `${s.line}: ${s.tokens.map((t) => (t.kind === 'string' ? JSON.stringify(t.value) : t.value)).join(' ')}${s.hasBlock ? ` { ${outline(s.children).join('; ')} }` : ''}`);
  const read = (text: string): string[] => outline(readStatements(text));

  it('counts the lines of the three kinds of line end', () => {
    const lines = ['uno', '/* dos', 'tres */ cuatro', '', 'cinco'];
    for (const end of ['\n', '\r\n', '\r']) expect(read(lines.join(end))).toEqual(['1: uno', '3: cuatro', '5: cinco']);
  });

  it('gives a block to its statement, and drops the braces without one', () => {
    expect(read('modelo { }')).toEqual(['1: modelo {  }']);
    expect(read('modelo\n// aparte\n{\n caja { lote }\n}\nvistas')).toEqual(['1: modelo { 4: caja { 4: lote } }', '6: vistas']);
    expect(read('{ perdido }\nuno }\n} dos')).toEqual(['2: uno', '3: dos']);
    expect(read('uno { a } { b }\ndos')).toEqual(['1: uno { 1: a }', '2: dos']);
    expect(read('uno {\n dos {\n  tres')).toEqual(['1: uno { 2: dos { 3: tres } }']);
  });

  it('reads escapes, empty strings and strings without an end', () => {
    expect(read(String.raw`caja "dijo \"hola\"" "C:\\datos" "una\ndos" ""`)).toEqual([String.raw`1: caja "dijo \"hola\"" "C:\\datos" "una\ndos" ""`]);
    expect(read('caja "sin fin { // \nbodega')).toEqual(['1: caja "sin fin { // "', '2: bodega']);
    expect(read('caja"pegada"fin')).toEqual(['1: caja "pegada" fin']);
  });

  it('takes a comment only where a token starts, and # only where a statement does', () => {
    expect(read('url https://example.com/a // nota\ncolor #1168bd\n # nota {\nbloque { # nota }\n}')).toEqual(['1: url https://example.com/a', '2: color #1168bd', '4: bloque {  }']);
    expect(read('uno /* a\nb */ dos\ntres /* sin fin\n cuatro')).toEqual(['1: uno dos', '3: tres']);
  });

  it('joins a line that ends in a backslash with the next one', () => {
    expect(read('caja \\\n  "Bodega" \\\r\n  "Sur"\nfin')).toEqual(['1: caja "Bodega" "Sur"', '4: fin']);
    expect(read('ruta C:\\datos')).toEqual(['1: ruta C:\\datos']);
  });

  it('splits both arrows from the words around them', () => {
    expect(readStatements('web->api--https->datos-1 --> x -- y')[0]?.tokens.map((t) => t.value)).toEqual(['web', '->', 'api', '--https->', 'datos-1', '-', '->', 'x', '--', 'y']);
  });

  it('stays quick with a long row of dashes', () => {
    expect(readStatements('-'.repeat(200_000))[0]?.tokens[0]?.value).toHaveLength(200_000);
  });
});

describe('Structurizr → architecture', () => {
  it('shows a multi-level model at its most detailed level', () => {
    const { spec, losses } = fixture('bank.dsl');
    expect(spec.title).toBe('Banca digital');
    expect(spec.nodes.map((n) => [n.id, n.icon])).toEqual([['cliente', 'user']]);
    const banco = zone(spec.zones, 'Banco');
    expect(banco.nodes.map((n) => [n.id, n.variant])).toEqual([
      ['soporte', 'default'],
      ['core', 'ext'],
      ['correo', 'ext'],
    ]);
    const banca = zone(spec.zones, 'banca');
    expect(banca.title).toBe('Banca por internet');
    expect(banca.nodes.map((n) => [n.id, n.icon, n.stereotype])).toEqual([
      ['spa', 'si:angular', 'JavaScript y Angular'],
      ['movil', 'mobile', 'Xamarin'],
      ['db', 'si:postgresql', 'PostgreSQL 15'],
    ]);
    const api = zone(spec.zones, 'api');
    expect(api.note).toBe('Java y Spring MVC');
    expect(api.nodes.map((n) => n.id)).toEqual(['login', 'cuentas', 'seguridad', 'fachada']);
    expect(api.nodes[3]?.lines[0]).toHaveLength(80);
    expect(api.nodes[3]?.lines[0]?.endsWith('…')).toBe(true);
    expect(edgeList(spec)).toEqual([
      'correo>cliente:Envía correos a',
      'cliente>soporte:Pregunta a · Teléfono',
      'soporte>core:Usa',
      'cliente>spa:Usa',
      'cliente>movil:Usa',
      'login>correo:Envía correos con · SMTP',
      'spa>login:Llama a · JSON/HTTPS',
      'spa>cuentas:Llama a · JSON/HTTPS',
      'movil>login:Llama a · JSON/HTTPS',
      'login>seguridad:Usa',
      'cuentas>fachada:Usa',
      'seguridad>db:Lee y escribe · JDBC',
      'fachada>core:Llama a · XML/HTTPS',
    ]);
    expect(losses).toEqual([
      'Se mostró el nivel más detallado: los sistemas y contenedores con elementos internos se dibujan como zonas.',
      'Se omitieron los entornos de despliegue (Producción).',
      'Se omitieron 3 relaciones de nivel superior ya representadas en detalle.',
      'Conexión hacia el grupo "api" redirigida a su primer nodo "login".',
      'Se omitieron las vistas y estilos de Structurizr (systemContext, container, dynamic, styles, themes): se importó el modelo completo.',
      'Las vistas dinámicas (pasos numerados) de Structurizr no se importan.',
    ]);
  });

  it('builds zones from deployment nodes when the model has nothing else', () => {
    const { spec, losses } = fixture('aws-deployment.dsl');
    expect(spec.title).toBe('Despliegue AWS');
    const region = zone(spec.zones, 'region');
    expect(region.title).toBe('us-east-1');
    expect(region.nodes.map((n) => [n.id, n.icon])).toEqual([
      ['dns', 'cloud:aws-route53'],
      ['lb', 'cloud:aws-alb'],
    ]);
    expect(zone(spec.zones, 'asg').note).toBe('EC2');
    expect(zone(spec.zones, 'asg').nodes[0]?.icon).toBe('cloud:aws-ec2');
    expect(zone(spec.zones, 'rds').nodes.map((n) => n.icon)).toEqual(['si:mysql', 'si:mysql']);
    expect(edgeList(spec)).toEqual([
      'dns>lb:Envía solicitudes a · HTTPS',
      'lb>web:Reparte · HTTPS',
      'web>primary:Lee y escribe · MySQL/TLS',
      'primary>replica:Replica',
      'web>primary:Consulta',
    ]);
    expect(losses).toContain('Se importó solo el entorno de despliegue "Producción"; se omitieron "Staging".');
    expect(losses).toContain('Conexión hacia el grupo "rds" redirigida a su primer nodo "primary".');
  });

  it('turns groups and enterprises into nested zones', () => {
    const { spec } = fixture('groups.dsl');
    const acme = zone(spec.zones, 'Acme');
    expect(acme.zones.map((z) => z.id)).toEqual(['Tiendas', 'Central']);
    expect(zone(spec.zones, 'Central').zones.map((z) => z.id)).toEqual(['Catalogo']);
    expect(zone(spec.zones, 'Catalogo').zones.map((z) => z.title)).toEqual(['Core Catálogo']);
    expect(zone(spec.zones, 'catalogo').nodes.map((n) => [n.id, n.icon])).toEqual([
      ['ingest', 'si:nestjs'],
      ['pg', 'si:postgresql'],
      ['bus', 'cloud:gcp-pubsub'],
    ]);
    expect(spec.nodes.map((n) => [n.id, n.variant])).toEqual([['proveedor', 'ext']]);
    expect(edgeList(spec)).toContain('ingest>caja:Expone precios');
  });

  it('resolves hierarchical identifiers and implicit sources', () => {
    const { spec, losses } = fixture('hierarchical.dsl');
    expect(edgeList(spec)).toEqual(['web>api:Llama a · REST', 'api>db:Lee y escribe · SQL', 'api>gw:Cobra con · HTTPS', 'u>web:Compra en']);
    expect(zone(spec.zones, 'shop').nodes.map((n) => n.icon)).toEqual(['si:nextdotjs', 'si:go', 'si:mongodb']);
    expect(losses).toContain('Relación Structurizr omitida: no existe "shop.nada".');
  });

  it('applies constants and archetypes, and reports what it cannot carry', () => {
    const { spec, losses } = fixture('constants-archetypes.dsl');
    expect(spec.nodes.map((n) => [n.title, n.variant])).toEqual([
      ['Cliente de Acme', 'default'],
      ['Sistema legado', 'ext'],
    ]);
    const plataforma = zone(spec.zones, 'plataforma');
    expect(plataforma.title).toBe('Plataforma Acme');
    expect(plataforma.nodes.map((n) => [n.id, n.stereotype])).toEqual([
      ['pedidos', 'Spring Boot'],
      ['stock', 'Quarkus'],
      ['broker', 'Kafka'],
      ['bd', 'Redis'],
    ]);
    expect(plataforma.nodes[2]?.icon).toBe('si:apachekafka');
    expect(plataforma.nodes[3]?.icon).toBe('si:redis');
    expect(edgeList(spec)).toEqual([
      'cliente>pedidos:Crea pedidos · HTTPS',
      'pedidos>broker:Publica · Kafka',
      'broker>stock:Consume',
      'pedidos>bd:Guarda · ${DESCONOCIDA}',
      'stock>legado:Sincroniza · SOAP',
    ]);
    expect(losses).toEqual(
      expect.arrayContaining(['Constante Structurizr sin definir: ${DESCONOCIDA}.', 'Se omitieron los archivos incluidos con !include de Structurizr.']),
    );
  });

  it('accepts a bare model and element names as references', () => {
    const { spec } = load('model {\n person "Ana López"\n softwareSystem "Inventario"\n Ana López -> Inventario "Consulta"\n}');
    expect(edgeList(spec)).toEqual(['Ana_Lopez>Inventario:Consulta']);
  });

  it('throws when the model is empty', () => {
    expect(() => importStructurizr('workspace {\n model {\n }\n}')).toThrow('Structurizr: el modelo no tiene elementos.');
  });
});

describe('Structurizr texts', () => {
  it('reads a text of several lines whole, with its braces and quotes, and goes on after it', () => {
    const { spec, losses } = load('workspace {\n  model {\n    a = softwareSystem "Shop" {\n      description """\n        Sells "things"\n        and { counts them\n      """\n    }\n    b = softwareSystem "Bank" """\n    a -> b "pays"\n  }\n}\n');
    expect(spec.nodes.map((n) => [n.title, n.lines])).toEqual([['Shop', ['Sells "things" and { counts them']], ['Bank', []]]);
    expect(spec.edges).toHaveLength(1);
    expect(losses).toEqual([]);
  });

  it('counts the lines of such a text', () => {
    expect(readStatements('a """x\ny\nz"""\nb').map((s) => s.line)).toEqual([1, 4]);
  });

  it('takes no word of the language for a tag, a view or a kind of element', () => {
    const { spec, losses } = load('workspace {\n  model {\n    a = softwareSystem "Shop" "" "constructor"\n    constructor x\n  }\n  views {\n    constructor x\n  }\n}\n');
    expect(spec.nodes[0]?.icon).toBeUndefined();
    expect(losses.join()).not.toContain('native code');
  });
});

describe('Structurizr fields without a place', () => {
  const model = (inside: string): string[] => load(`workspace {\n model {\n a = softwareSystem "Shop" {\n ${inside}\n }\n }\n}`).losses;

  it.each(['url https://example.com', 'properties {\n x y\n }', 'perspectives {\n x y\n }'])('are told: %s', (field) => {
    expect(model(field)).toEqual([expect.stringContaining(`"${field.split(' ')[0] ?? ''}"`)]);
    expect(load(`workspace {\n ${field}\n model {\n a = person "Ana"\n }\n}`).losses).toHaveLength(1);
    expect(load(`workspace {\n model {\n a = person "Ana"\n a -> a "Thinks" {\n ${field}\n }\n }\n}`).losses).toHaveLength(1);
  });

  it('in a deployment too, where one instance is no news', () => {
    const node = (rest: string): string[] => load(`workspace {\n model {\n deploymentNode "Server" "" "" "" ${rest}\n }\n}`).losses;
    expect(node('"4"')).toEqual([expect.stringContaining('"instances"')]);
    expect(node('"1"')).toEqual([]);
    expect(node('{\n instances 3\n }')).toHaveLength(1);
    expect(node('{\n infrastructureNode "Queue" {\n healthCheck "x" "https://example.com"\n }\n }')).toEqual([expect.stringContaining('"healthCheck"')]);
  });

  it('and the block of a directive says that its relationships are not there', () => {
    const { losses } = load('workspace {\n model {\n a = person "Ana"\n b = person "Bea"\n !element a {\n a -> b "Calls"\n }\n }\n}');
    expect(losses).toEqual([expect.stringMatching(/"!element a".*relaciones/)]);
  });

  it('a group of a deployment is a zone, with what it holds', () => {
    const { spec, losses } = load('workspace {\n model {\n deploymentEnvironment "Live" {\n group "Europe" {\n deploymentNode "Server" {\n group "Core" {\n infrastructureNode "Queue"\n }\n }\n }\n group "Empty" {\n }\n }\n }\n}');
    expect(zone(spec.zones, 'Europe').zones.map((z) => z.id)).toEqual(['Server']);
    expect(zone(spec.zones, 'Core').nodes.map((n) => n.title)).toEqual(['Queue']);
    expect(spec.zones).toHaveLength(1);
    expect(losses).toEqual([]);
  });
});

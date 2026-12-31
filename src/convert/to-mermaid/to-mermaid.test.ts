import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DiagramSpecSchema, type DiagramSpec, type DiagramSpecInput } from 'oak-format/engine/types.js';
import { importMermaid } from '../mermaid/index.js';
import { exportMermaid } from './index.js';

const SPECS = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'fixtures', 'specs');

const fixture = (name: string): DiagramSpec => DiagramSpecSchema.parse(JSON.parse(readFileSync(join(SPECS, `${name}.json`), 'utf8')));
const parse = (input: DiagramSpecInput): DiagramSpec => DiagramSpecSchema.parse(input);
const lines = (text: string): string[] => text.split('\n').map((l) => l.trim());

describe('spec fixtures', () => {
  it.each(readdirSync(SPECS).filter((f) => f.endsWith('.json')))('%s is a valid spec and exports without throwing', (file) => {
    const spec = DiagramSpecSchema.safeParse(JSON.parse(readFileSync(join(SPECS, file), 'utf8')));
    expect(spec.success).toBe(true);
    if (spec.success) expect(exportMermaid(spec.data).text.length).toBeGreaterThan(0);
  });
});

describe('flow', () => {
  const { text, losses } = exportMermaid(fixture('flow'));
  const l = lines(text);

  it('writes front-matter title and direction', () => {
    expect(text.startsWith('---\ntitle: Ingesta de pedidos\n---\nflowchart LR\n')).toBe(true);
  });

  it('maps every kind to its shape', () => {
    expect(l).toContain('inicio((" "))');
    expect(l).toContain('recibir["Recibir pedido<br/>HTTP POST /orders"]');
    expect(l).toContain('valido{"¿Pedido #quot;válido#quot;?"}');
    expect(l).toContain('split@{ shape: fork, label: "" }');
    expect(l).toContain('nota>"Idempotente por order_id"]');
    expect(l).toContain('fin(((" ")))');
  });

  it('maps the new flowchart kinds to their closest shape', () => {
    const { text } = exportMermaid(
      parse({
        type: 'flow',
        nodes: [
          { id: 'term', kind: 'terminator', label: 'Inicio' },
          { id: 'data', kind: 'data', label: 'Datos' },
          { id: 'db', kind: 'database', label: 'Base' },
          { id: 'doc', kind: 'document', label: 'Doc' },
          { id: 'multi', kind: 'multi-document', label: 'Docs' },
          { id: 'pre', kind: 'predefined', label: 'Sub' },
          { id: 'prep', kind: 'preparation', label: 'Prep' },
          { id: 'con', kind: 'connector', label: 'A' },
          { id: 'manual', kind: 'manual-input', label: 'Manual' },
          { id: 'delay', kind: 'delay', label: 'Espera' },
          { id: 'display', kind: 'display', label: 'Pantalla' },
          { id: 'off', kind: 'off-page', label: '1' },
          { id: 'ann', kind: 'annotation', label: 'Nota' },
        ],
        edges: [],
      }),
    );
    const out = lines(text);
    expect(out).toContain('term(["Inicio"])');
    expect(out).toContain('data[/"Datos"/]');
    expect(out).toContain('db[("Base")]');
    expect(out).toContain('doc["Doc"]');
    expect(out).toContain('multi["Docs"]');
    expect(out).toContain('pre[["Sub"]]');
    expect(out).toContain('prep{{"Prep"}}');
    expect(out).toContain('con(("A"))');
    expect(out).toContain('manual["Manual"]');
    expect(out).toContain('delay["Espera"]');
    expect(out).toContain('display["Pantalla"]');
    expect(out).toContain('off["1"]');
    expect(out).toContain('ann["Nota"]');
  });

  it('writes lanes as subgraphs holding their nodes, loose nodes at top', () => {
    const api = l.indexOf('subgraph api["API pública"]');
    const core = l.indexOf('subgraph core["Core · procesamiento"]');
    expect(api).toBeGreaterThan(-1);
    expect(core).toBeGreaterThan(api);
    expect(l.indexOf('rechazo["Responder 400"]')).toBeLessThan(core);
    expect(l.indexOf('auditar["Auditar"]')).toBeLessThan(api);
  });

  it('maps edge kinds and labels', () => {
    expect(l).toContain('valido -->|"sí"| split');
    expect(l).toContain('split -.-> notificar');
    expect(l).toContain('guardar <--> auditar');
    expect(l).toContain('nota --- guardar');
    expect(losses).toEqual([]);
  });

  it('reports lossy edge kinds, status, icons and renamed ids', () => {
    const out = exportMermaid(
      parse({
        type: 'flow',
        kicker: 'K',
        nodes: [
          { id: 'a-b', label: 'A', status: 'prop', icon: 'db' },
          { id: 'end', kind: 'end' },
          { id: '1x', label: 'X' },
        ],
        edges: [
          { from: 'a-b', to: 'end', kind: 'prop' },
          { from: 'end', to: '1x', kind: 'risk' },
        ],
      }),
    );
    expect(lines(out.text)).toContain('a_b -.-> end_');
    expect(lines(out.text)).toContain('end_ ==> n1x');
    expect(out.text).toContain('flowchart TD');
    expect(out.losses).toContain('Ids renombrados para Mermaid: a-b → a_b, end → end_, 1x → n1x.');
    expect(out.losses.join('\n')).toMatch(/kicker/);
    expect(out.losses.join('\n')).toMatch(/status/);
    expect(out.losses.join('\n')).toMatch(/íconos/);
    expect(out.losses.join('\n')).toMatch(/prop/);
    expect(out.losses.join('\n')).toMatch(/risk/);
  });
});

describe('architecture', () => {
  it('uses flowchart when edges carry labels', () => {
    const { text, losses } = exportMermaid(fixture('arch-labels'));
    const l = lines(text);
    expect(l).toContain('flowchart LR');
    expect(l).toContain('cliente["App de clientes"]');
    expect(l).toContain('subgraph nube["GCP · VPC"]');
    expect(l).toContain('subgraph datos["Datos"]');
    expect(l).toContain('pedidos["orders-api<br/>Cloud Run · 3 instancias"]');
    expect(l).toContain('pedidos -->|"SQL · TLS"| db');
    expect(l).toContain('pedidos <--> cache');
    expect(l.indexOf('subgraph datos["Datos"]')).toBeGreaterThan(l.indexOf('subgraph nube["GCP · VPC"]'));
    expect(losses).toContain('Se exportó como flowchart porque architecture-beta no admite etiquetas en conexiones.');
  });

  it('uses architecture-beta otherwise, with nested groups and generic icons', () => {
    const { text, losses } = exportMermaid(fixture('arch-plain'));
    const l = lines(text);
    expect(l).toContain('architecture-beta');
    expect(l).toContain('service usuario(internet)[Usuario]');
    expect(l).toContain('service internet(internet)[Internet]');
    expect(l).toContain('group gcp(cloud)[Google Cloud]');
    expect(l).toContain('service web(server)[Web] in gcp');
    expect(l).toContain('group datos(cloud)[Capa de datos] in gcp');
    expect(l).toContain('service sql(database)[Base SQL] in datos');
    expect(l).toContain('service archivos(disk)[Archivos] in datos');
    expect(l).toContain('group analitica(cloud)[Analítica] in datos');
    expect(l).toContain('service bq(database)[Data warehouse] in analitica');
    expect(l).toContain('usuario:R -- L:internet');
    expect(l).toContain('internet:R --> L:web');
    expect(l).toContain('web:R <--> L:archivos');
    expect(losses).toEqual([expect.stringContaining('Los íconos de tecnología se reemplazaron por íconos genéricos de architecture-beta.')]);
  });

  it('maps catalog technologies to built-in icons', () => {
    const { text } = exportMermaid(
      parse({
        type: 'architecture',
        direction: 'down',
        nodes: [
          { id: 'pg', tech: 'postgres' },
          { id: 'gcs', tech: 'gcp.gcs' },
          { id: 'cdn', tech: 'aws.cloudfront' },
          { id: 'run', tech: 'gcp.cloudrun' },
        ],
        edges: [{ from: 'cdn', to: 'run' }],
      }),
    );
    const l = lines(text);
    expect(l).toContain('service pg(database)[PostgreSQL]');
    expect(l).toContain('service gcs(disk)[Cloud Storage]');
    expect(l).toContain('service cdn(internet)[CloudFront]');
    expect(l).toContain('service run(server)[Cloud Run]');
    expect(l).toContain('cdn:B --> T:run');
  });
});

describe('gantt', () => {
  const { text, losses } = exportMermaid(fixture('gantt'));
  const l = lines(text);
  it('writes header, sections and tasks', () => {
    expect(l.slice(0, 4)).toEqual(['gantt', 'title Plan de implementación', 'dateFormat YYYY-MM-DD', 'excludes weekends']);
    expect(l).toContain('section Diseño');
    expect(l).toContain('Relevamiento :done, relev, 2026-11-02, 2w');
    expect(l).toContain('Diseño aprobado :milestone, diseno, after modelo contrato, 0d');
    expect(l).toContain('Contrato de integración :active, contrato, after relev, 5d');
    expect(l).toContain('Pruebas de carga :crit, carga, after ingesta, 1.5w');
    expect(l).toContain('Cierre :cierre, 2027-01-29, 2027-02-05');
    expect(losses).toEqual([]);
  });

  it('reports unsupported task fields and cleans names', () => {
    const out = exportMermaid(
      parse({
        type: 'gantt',
        today: '2026-01-01',
        sections: [{ title: 'S', tasks: [{ id: 't', name: 'Fase: #1', start: '2026-01-01', duration: '1d', status: 'prop', owner: 'Ana', progress: 50 }] }],
      }),
    );
    expect(lines(out.text)).toContain('Fase- -1 :t, 2026-01-01, 1d');
    expect(out.losses.join('\n')).toMatch(/":" y "#"/);
    expect(out.losses.join('\n')).toMatch(/prop/);
    expect(out.losses.join('\n')).toMatch(/owner/);
    expect(out.losses.join('\n')).toMatch(/progress/);
    expect(out.losses.join('\n')).toMatch(/today/);
  });

  it('exports holidays as excludes, the critical path as crit and reports the visual extras', () => {
    const out = exportMermaid(
      parse({
        type: 'gantt',
        workdays: true,
        holidays: ['2026-12-25'],
        critical: true,
        summaries: true,
        barText: 'owner',
        markers: [{ date: '2026-12-31', label: 'Cierre' }],
        sections: [
          {
            title: 'S',
            color: 'blue',
            tasks: [
              { id: 'a', name: 'A', start: '2026-12-21', duration: '3d', label: 'x' },
              { id: 'b', name: 'B', after: 'a', duration: '2d', status: 'done' },
              { id: 'c', name: 'C', start: '2026-12-21', duration: '1d' },
            ],
          },
        ],
      }),
    );
    const l = lines(out.text);
    expect(l).toContain('excludes weekends, 2026-12-25');
    expect(l).toContain('A :crit, a, 2026-12-21, 3d');
    expect(l).toContain('B :crit, done, b, after a, 2d');
    expect(l).toContain('C :c, 2026-12-21, 1d');
    const all = out.losses.join('\n');
    for (const word of ['color', 'markers', 'summaries', 'barText', 'label', 'crit']) expect(all).toContain(word);
  });

  it('writes the computed start of a lagged task and drops collapsed, baseline and workload', () => {
    const out = exportMermaid(
      parse({
        type: 'gantt',
        workdays: true,
        workload: true,
        baseline: { a: { start: '2026-12-14', end: '2026-12-16' } },
        sections: [
          {
            title: 'S',
            collapsed: true,
            tasks: [
              { id: 'a', name: 'A', start: '2026-12-14', duration: '5d', owner: 'Ana' },
              { id: 'b', name: 'B', after: 'a', lag: '2d', duration: '2d' },
              { id: 'c', name: 'C', after: 'a', lag: '0d', duration: '1d' },
              { id: 'm', name: 'M', after: 'b', lag: '1d', milestone: true },
            ],
          },
        ],
      }),
    );
    const l = lines(out.text);
    expect(l).toContain('B :b, 2026-12-23, 2d');
    expect(l).toContain('C :c, after a, 1d');
    expect(l).toContain('M :milestone, m, 2026-12-25, 0d');
    const all = out.losses.join('\n');
    for (const word of ['lag', 'collapsed', 'baseline', 'workload']) expect(all).toContain(word);
  });

  it('writes holidays alone without weekends', () => {
    const out = exportMermaid(parse({ type: 'gantt', holidays: ['2027-01-01'], sections: [{ title: 'S', tasks: [{ id: 'a', name: 'A', start: '2026-12-21', duration: '3d' }] }] }));
    expect(lines(out.text)).toContain('excludes 2027-01-01');
    expect(out.losses).toEqual([]);
  });
});

describe('sequence', () => {
  const { text, losses } = exportMermaid(fixture('sequence'));
  const l = lines(text);
  it('declares participants, except those created later', () => {
    expect(l.slice(0, 7)).toEqual([
      'sequenceDiagram',
      'title Checkout',
      'autonumber',
      'actor cliente as Cliente',
      'participant web as Web',
      'participant api as API de pedidos',
      'participant pago as Pasarela de pago',
    ]);
    expect(l.filter((x) => x.includes('participant worker'))).toEqual(['create participant worker as Worker']);
  });

  it('writes messages, activations, notes and blocks', () => {
    expect(l).toContain('web->>+api: POST /orders');
    expect(l).toContain('Note right of api: Valida stock y precios');
    expect(l).toContain('alt pago con tarjeta');
    expect(l).toContain('else transferencia');
    expect(l).toContain('pago-->>-api: Aprobado');
    expect(l).toContain('loop cada 5 s');
    expect(l).toContain('web-)api: GET /orders/{id}');
    expect(l).toContain('par notificar');
    expect(l).toContain('and responder');
    expect(l).toContain('Note over web,api: Fin del flujo');
    const create = l.indexOf('create participant worker as Worker');
    expect(l[create + 1]).toBe('api->>worker: Crear worker');
    const destroy = l.indexOf('destroy worker');
    expect(l[destroy + 1]).toBe('api->>worker: Terminar');
    expect(l.filter((x) => x === 'end')).toHaveLength(3);
    expect(losses).toEqual([]);
  });

  it('reports dividers, kinds and else branches Mermaid cannot hold', () => {
    const out = exportMermaid(
      parse({
        type: 'sequence',
        participants: [{ id: 'a', kind: 'database' }, { id: 'b' }],
        steps: [
          { divider: 'Fase 2' },
          { from: 'a', to: 'b', activate: true, deactivate: true },
          { block: 'loop', steps: [], else: [{ steps: [{ from: 'b', to: 'a', kind: 'reply' }] }] },
        ],
      }),
    );
    const l2 = lines(out.text);
    expect(l2).toContain('participant a');
    expect(l2).toContain('Note over a,b: Fase 2');
    expect(l2).toContain('a->>+b:');
    expect(l2).toContain('deactivate a');
    expect(l2).toContain('b-->>a:');
    expect(out.losses).toHaveLength(3);
  });
});

describe('er', () => {
  const { text, losses } = exportMermaid(fixture('er'));
  const l = lines(text);
  it('writes entities with alias, columns and keys', () => {
    expect(l).toContain('CUSTOMER["Cliente"] {');
    expect(l).toContain('varchar email UK "único por país"');
    expect(l).toContain('uuid customer_id FK');
    expect(l).toContain('COUPON {');
  });

  it('writes relations with crow-foot tokens', () => {
    expect(l).toContain('CUSTOMER ||..o{ ORDER : "places"');
    expect(l).toContain('ORDER ||--|{ LINE_ITEM : "contains"');
    expect(l).toContain('PRODUCT |o..o{ LINE_ITEM : "appears in"');
    expect(l).toContain('CUSTOMER |o..o| CUSTOMER : "refers"');
    expect(losses).toEqual([]);
  });

  it('fills missing types and reports nullable', () => {
    const out = exportMermaid(
      parse({ type: 'er', entities: [{ id: 'A', columns: [{ name: 'full name', nullable: true }] }, { id: 'B' }], relations: [{ from: 'A', to: 'B', fromCard: 'many', toCard: 'one' }] }),
    );
    const l2 = lines(out.text);
    expect(l2).toContain('string full_name');
    expect(l2).toContain('A }|..|| B : ""');
    expect(l2).not.toContain('B {');
    expect(out.losses).toHaveLength(3);
  });

  it('reports bound relation key columns once', () => {
    const out = exportMermaid(
      parse({
        type: 'er',
        entities: [
          { id: 'A', columns: [{ name: 'id', type: 'int', key: 'pk' }] },
          {
            id: 'B',
            columns: [
              { name: 'id', type: 'int', key: 'pk' },
              { name: 'a_id', type: 'int' },
            ],
          },
        ],
        relations: [
          { from: 'A', to: 'B', fromCard: 'one', toCard: 'zero-many', fromColumns: ['id'], toColumns: ['a_id'] },
          { from: 'A', to: 'B', fromCard: 'one', toCard: 'zero-many', fromColumns: ['id'], toColumns: ['a_id'] },
        ],
      }),
    );
    expect(out.losses).toEqual(['Mermaid no admite las columnas de clave de una relación; se omitieron.']);
  });
});

describe('class', () => {
  const { text, losses } = exportMermaid(fixture('class'));
  const l = lines(text);
  it('writes classes with stereotype, members and aliases', () => {
    expect(l).toContain('class Entity {');
    expect(l).toContain('<<abstract>>');
    expect(l).toContain('+equals(other) bool');
    expect(l).toContain('class Order["Pedido"] {');
    expect(l).toContain('class Logger');
  });

  it('nests namespace classes', () => {
    const ns = l.indexOf('namespace ventas {');
    expect(ns).toBeGreaterThan(-1);
    expect(l.indexOf('class Order["Pedido"] {')).toBeGreaterThan(ns);
    expect(l.indexOf('class LineItem {')).toBeGreaterThan(ns);
    expect(l.indexOf('class Entity {')).toBeGreaterThan(l.indexOf('}', l.indexOf('class LineItem {') + 1) + 1);
  });

  it('puts the parent on "to" and the whole on "from"', () => {
    expect(l).toContain('Entity <|-- Order');
    expect(l).toContain('Auditable <|.. Order');
    expect(l).toContain('Order "1" *-- "1..*" LineItem');
    expect(l).toContain('Customer o-- Order : pertenece a');
    expect(l).toContain('Customer "1" --> "0..*" Coupon : usa');
    expect(l).toContain('Order ..> Logger');
    expect(losses).toEqual([]);
  });
});

describe('state', () => {
  const { text, losses } = exportMermaid(fixture('state'));
  const l = lines(text);
  it('writes states, pseudo-states and kinds', () => {
    expect(l.slice(0, 5)).toEqual(['---', 'title: Ciclo de vida del pedido', '---', 'stateDiagram-v2', 'direction LR']);
    expect(l).toContain('state Validar <<choice>>');
    expect(l).toContain('state Division <<fork>>');
    expect(l).toContain('state Union <<join>>');
    expect(l).toContain('state "Pagando con tarjeta" as Pagando');
    expect(l).toContain('Borrador : entry / crear carrito');
    expect(l).toContain('Pagando : do / reintentar 3 veces');
    expect(l).toContain('Pagando : exit / liberar reserva');
    expect(l).toContain('note right of Borrador : Editable por el cliente');
    expect(l).not.toContain('inicio');
  });

  it('scopes [*] transitions inside composite states', () => {
    const open = l.indexOf('state Preparacion {');
    const close = l.indexOf('}', open);
    const inner = l.slice(open, close);
    expect(inner).toContain('[*] --> Picking');
    expect(inner).toContain('Packing --> [*]');
    expect(inner).toContain('Picking --> Packing');
    expect(l.indexOf('[*] --> Borrador')).toBeGreaterThan(close);
    expect(l).toContain('Validar --> Pagando : stock ok');
    expect(l).toContain('Union --> [*]');
    expect(losses).toEqual([]);
  });
});

describe('mindmap', () => {
  it('indents children and wraps labels with brackets', () => {
    const { text, losses } = exportMermaid(fixture('mindmap'));
    const raw = text.split('\n');
    expect(raw).toContain('mindmap');
    expect(raw).toContain('  Core Catálogo');
    expect(raw).toContain('    Ingesta');
    expect(raw).toContain('      Pub/Sub');
    expect(raw.some((x) => /^ {6}n\d+\["`Validación \(zod\)`"\]$/.test(x))).toBe(true);
    expect(losses).toEqual([]);
  });
});

describe('gitgraph', () => {
  it('writes init for a custom main branch and every action', () => {
    const { text, losses } = exportMermaid(fixture('gitgraph'));
    const l = lines(text);
    expect(l).toContain("%%{init: { 'gitGraph': { 'mainBranchName': 'trunk' } } }%%");
    expect(l).toContain('gitGraph');
    expect(l).toContain('commit id: "init" msg: "Estructura inicial"');
    expect(l).toContain('commit id: "c2" tag: "v0.1"');
    expect(l).toContain('commit id: "c3" type: HIGHLIGHT');
    expect(l).toContain('commit id: "c5" type: REVERSE');
    expect(l).toContain('branch feature/login');
    expect(l).toContain('checkout develop');
    expect(l).toContain('merge feature/login id: "m1"');
    expect(l).toContain('cherry-pick id: "c4"');
    expect(l).toContain('merge develop tag: "v1.0"');
    expect(losses).toEqual([]);
  });
});

describe('chart', () => {
  it('writes pie charts', () => {
    const { text, losses } = exportMermaid(fixture('chart-pie'));
    const l = lines(text);
    expect(l[0]).toBe('pie showData title Ventas por canal');
    expect(l).toContain('"Tienda" : 52.5');
    expect(losses).toEqual([]);
  });

  it('writes bar charts with y range', () => {
    const { text, losses } = exportMermaid(fixture('chart-bar'));
    expect(lines(text)).toEqual([
      'xychart-beta',
      'title "Pedidos por mes"',
      'x-axis ["Ene", "Feb", "Mar", "Abr", "May", "Jun"]',
      'y-axis "pedidos" 0 --> 5000',
      'bar [1200, 1800, 2400, 2100, 3600, 4200]',
      '',
    ]);
    expect(losses).toEqual([]);
  });

  it('writes line charts and reports series names', () => {
    const { text, losses } = exportMermaid(fixture('chart-line'));
    const l = lines(text);
    expect(l).toContain('y-axis "ms"');
    expect(l.filter((x) => x.startsWith('line ['))).toHaveLength(2);
    expect(losses).toEqual(['Mermaid no admite nombres de series; se omitieron.']);
  });

  it('reports donut, hbar and stacked approximations', () => {
    const donut = exportMermaid(parse({ type: 'chart', kind: 'donut', showValues: false, categories: ['a'], series: [{ name: 'x', values: [1] }, { name: 'y', values: [2] }] }));
    expect(lines(donut.text)[0]).toBe('pie');
    expect(donut.losses).toHaveLength(2);
    const hbar = exportMermaid(parse({ type: 'chart', kind: 'hbar', categories: ['a'], series: [{ name: 'Serie 1', values: [1] }] }));
    expect(lines(hbar.text)[0]).toBe('xychart-beta horizontal');
    const stacked = exportMermaid(parse({ type: 'chart', kind: 'stacked', yMin: 0, categories: ['a'], series: [{ name: 'Serie 1', values: [1] }] }));
    expect(stacked.losses).toHaveLength(2);
  });
});

describe('wireframe', () => {
  it('is not expressible', () => {
    const out = exportMermaid(parse({ type: 'wireframe', screens: [{ elements: [{ kind: 'button', text: 'OK' }] }] }));
    expect(out).toEqual({ text: '', losses: ['El tipo wireframe no se puede expresar en Mermaid.'] });
  });
});

describe('shapes and comments', () => {
  it('are reported as losses through the shared base helper', () => {
    const out = exportMermaid(
      parse({
        type: 'flow',
        nodes: [{ id: 'a' }],
        edges: [],
        shapes: [{ id: 's', kind: 'text', x: 0, y: 0, text: 'nota' }],
        comments: [{ id: 'c', x: 0, y: 0, text: '¿?' }],
      }),
    );
    expect(out.losses).toEqual(['Mermaid no admite formas libres ("shapes"); se omitieron.', 'Mermaid no admite comentarios ("comments"); se omitieron.']);
    expect(out.text).not.toContain('nota');
  });

  it('stay silent when the lists are empty', () => {
    expect(exportMermaid(parse({ type: 'flow', nodes: [{ id: 'a' }], edges: [], shapes: [], comments: [] })).losses).toEqual([]);
  });
});

describe('manual edge paths', () => {
  const LOSS = 'Mermaid no conserva el trazado manual de las conexiones.';

  it('are reported for edges, state transitions and relations', () => {
    const flow = parse({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', via: [{ x: 1, y: 2 }] }] });
    const state = parse({ type: 'state', states: [{ id: 'a' }, { id: 'b' }], transitions: [{ from: 'a', to: 'b', exit: 'top' }] });
    const er = parse({ type: 'er', entities: [{ id: 'a' }, { id: 'b' }], relations: [{ from: 'a', to: 'b', labelAt: 0.5 }] });
    for (const spec of [flow, state, er]) expect(exportMermaid(spec).losses, spec.type).toContain(LOSS);
  });

  it('stay silent for an empty via list', () => {
    const flow = parse({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', via: [] }] });
    expect(exportMermaid(flow).losses).not.toContain(LOSS);
  });
});

describe('text that tries to be an instruction', () => {
  const LINK = 'click a href "javascript:alert(1)"';
  const BREAKS = ['\n', '\r', '\r\n', '\u2028'];
  /** Puts the text in every free field of the document that takes it. */
  const poisoned = (value: unknown, text: string, accept: (next: unknown) => boolean): unknown => {
    let doc = structuredClone(value);
    const paths: (string | number)[][] = [];
    const walk = (at: unknown, path: (string | number)[]): void => {
      if (typeof at === 'string') paths.push(path);
      else if (Array.isArray(at)) at.forEach((item, i) => walk(item, [...path, i]));
      else if (typeof at === 'object' && at !== null) for (const [key, item] of Object.entries(at)) walk(item, [...path, key]);
    };
    walk(doc, []);
    const put = (at: unknown, [key, ...rest]: (string | number)[]): unknown => {
      if (key === undefined) return `${String(at)}${text}`;
      if (Array.isArray(at)) return at.map((item: unknown, i) => (i === key ? put(item, rest) : item));
      return Object.fromEntries(Object.entries(at as object).map(([k, item]) => [k, k === key ? put(item, rest) : (item as unknown)]));
    };
    for (const path of paths) {
      const next = put(doc, path);
      if (accept(next)) doc = next;
    }
    return doc;
  };
  const files = readdirSync(SPECS).filter((f) => f.endsWith('.json'));

  it.each(files.flatMap((file) => BREAKS.map((br) => [file, br] as const)))('%s: a break %j does not start a line', (file, br) => {
    const raw: unknown = JSON.parse(readFileSync(join(SPECS, file), 'utf8'));
    const doc = poisoned(raw, `${br}${LINK}`, (next) => DiagramSpecSchema.safeParse(next).success);
    expect(JSON.stringify(doc)).toContain('alert(1)');
    const { text } = exportMermaid(DiagramSpecSchema.parse(doc));
    expect(text.split(/[\r\n\u2028\u2029]/).filter((line) => /^\s*click\b/.test(line))).toEqual([]);
  });

  it.each(files)('%s: a directive does not pass', (file) => {
    const raw: unknown = JSON.parse(readFileSync(join(SPECS, file), 'utf8'));
    const doc = poisoned(raw, ' %%{init: {"theme":"x"}}%% %%%{init: {}}%%', (next) => DiagramSpecSchema.safeParse(next).success);
    expect(exportMermaid(DiagramSpecSchema.parse(doc)).text).not.toMatch(/%%\{(?!init: \{ 'gitGraph')/);
  });

  it('a class is not closed by the text of its members or its stereotype', () => {
    const { text } = exportMermaid(parse({ type: 'class', classes: [{ id: 'A', stereotype: `x>> } ${LINK}`, methods: [`+x() } ${LINK}`] }], relations: [] }));
    expect(text.match(/\}/g)).toHaveLength(1);
  });

  it('a table is not closed by the type of a column', () => {
    const { text } = exportMermaid(parse({ type: 'er', entities: [{ id: 'A', columns: [{ name: 'id', type: 'int } B {' }] }], relations: [] }));
    expect(text.match(/\}/g)).toHaveLength(1);
  });

  it('a `;` stays in the message and comes back when the text is read', () => {
    const { text } = exportMermaid(parse({ type: 'sequence', participants: [{ id: 'a', label: 'A' }], steps: [{ from: 'a', to: 'a', label: 'save; link a: x' }] }));
    expect(text).toContain('save#59; link a');
    expect(JSON.stringify(importMermaid(text))).toContain('save; link a: x');
  });
});

describe('what Mermaid has no place for is told', () => {
  it('a flowchart shape that becomes a box or a circle', () => {
    const kinds = ['document', 'multi-document', 'manual-input', 'manual-operation', 'off-page', 'delay', 'display', 'annotation'] as const;
    const { text, losses } = exportMermaid(parse({ type: 'flow', nodes: [...kinds.map((kind, i) => ({ id: `n${i}`, kind, label: 'Label', sub: 'Below' })), { id: 'c', kind: 'connector', label: 'A' }], edges: [] }));
    for (const kind of kinds) expect(losses.join('\n')).toContain(`"${kind}"`);
    expect(losses.join('\n')).toContain('"connector"');
    // These kinds do write their subtitle, so it is not a loss.
    expect(text.match(/Label<br\/>Below/g)).toHaveLength(kinds.length);
    expect(losses.join('\n')).not.toContain('"sub"');
    expect(exportMermaid(parse({ type: 'flow', nodes: [{ id: 'a', kind: 'decision', label: 'A', sub: 'Below' }], edges: [] })).losses.join()).toContain('"sub"');
  });

  it('a relation end without cardinality', () => {
    const relation = (toCard: 'none' | 'one') => exportMermaid(parse({ type: 'er', entities: [{ id: 'A' }, { id: 'B' }], relations: [{ from: 'A', to: 'B', fromCard: 'one', toCard }] })).losses.join();
    expect(relation('none')).toContain('"none"');
    expect(relation('one')).toBe('');
  });

  it('the signs of a column type that its grammar refuses', () => {
    const typed = (type: string) => {
      const { text, losses } = exportMermaid(parse({ type: 'er', entities: [{ id: 'A', columns: [{ name: 'c', type }] }], relations: [] }));
      return [lines(text)[2], losses.length];
    };
    expect(typed('decimal(10,2)')).toEqual(['decimal(10,2) c', 0]);
    expect(typed("enum('a','b')")).toEqual(['enum(a,b) c', 1]);
    expect(typed('array<string>')).toEqual(['array~string~ c', 1]);
    expect(typed('2d/x')).toEqual(['_2dx c', 1]);
    for (const part of ['<', '<a', '~', "'", ' ']) {
      const start = performance.now();
      typed(`a${part.repeat(50_000 / part.length)}!`);
      expect(performance.now() - start).toBeLessThan(500);
    }
  });

  it('a task whose id is a tag of Mermaid keeps its dependencies', () => {
    const ids = ['done', 'active', 'crit', 'milestone', 'vert'];
    const tasks = ids.map((id, i) => ({ id, name: `Task ${i}`, duration: '2d', ...(i === 0 ? { start: '2026-01-05' } : { after: ids[i - 1] ?? '' }) }));
    const { text, losses } = exportMermaid(parse({ type: 'gantt', sections: [{ title: 'S', tasks }] }));
    expect(text).toContain('Task 1 :active_, after done_, 2d');
    expect(losses.join()).toContain('done → done_');
    const back = parse(importMermaid(text).data as DiagramSpecInput);
    expect(back.type === 'gantt' && back.sections[0]?.tasks.map(({ id, status, after }) => [id, status, after])).toEqual(ids.map((id, i) => [id, 'planned', ids[i - 1]]));
  });
});

it('writes a state diagram in the time of its size', () => {
  const states = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}` }));
  const spec = parse({ type: 'state', states, transitions: Array.from({ length: 40_000 }, (_, i) => ({ from: `s${i % 10}`, to: `s${(i + 1) % 10}` })) });
  const start = performance.now();
  expect(lines(exportMermaid(spec).text).filter((line) => line.includes('-->'))).toHaveLength(40_000);
  expect(performance.now() - start).toBeLessThan(800);
});

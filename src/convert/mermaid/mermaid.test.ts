import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type DiagramSpec, DiagramSpecSchema, type FlowNodeKind } from 'oak-format/engine/types.js';
import { importDiagram } from '../index.js';

const FIXTURES = join(import.meta.dirname, '..', 'fixtures', 'mermaid');

type Of<K extends DiagramSpec['type']> = Extract<DiagramSpec, { type: K }>;

function load(text: string): { spec: DiagramSpec; losses: string[] } {
  const r = importDiagram(text, 'mermaid');
  const parsed = DiagramSpecSchema.safeParse(r.data);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues.slice(0, 3)));
  return { spec: parsed.data, losses: r.losses };
}

function as<K extends DiagramSpec['type']>(spec: DiagramSpec, type: K): Of<K> {
  expect(spec.type).toBe(type);
  return spec as Of<K>;
}

function fixture<K extends DiagramSpec['type']>(name: string, type: K): { spec: Of<K>; losses: string[] } {
  const { spec, losses } = load(readFileSync(join(FIXTURES, name), 'utf8'));
  return { spec: as(spec, type), losses };
}

function flowIntegrity(spec: Of<'flow'>): void {
  const ids = new Set(spec.nodes.map((n) => n.id));
  expect(ids.size).toBe(spec.nodes.length);
  for (const e of spec.edges) {
    expect(ids.has(e.from), e.from).toBe(true);
    expect(ids.has(e.to), e.to).toBe(true);
  }
  const inLane = (spec.lanes ?? []).flatMap((l) => l.nodes);
  expect(new Set(inLane).size).toBe(inLane.length);
  for (const id of inLane) expect(ids.has(id)).toBe(true);
}

const flow = (text: string): { spec: Of<'flow'>; losses: string[] } => {
  const { spec, losses } = load(text);
  const f = as(spec, 'flow');
  flowIntegrity(f);
  return { spec: f, losses };
};

interface FlowCase {
  name: string;
  text: string;
  /** The text of every node in order, the label and its second line together. */
  nodes: string[];
  /** The kind of every node, where the case is about its shape. */
  kinds?: FlowNodeKind[];
  /** Every link in order, as `from > to` or `from > to: text`, with the ids that the import makes: plain letters, no accents. */
  links?: string[];
  /** Every lane in order, as `title: node, node`. */
  lanes?: string[];
}

describe('Mermaid flowchart', () => {
  it('imports the platform fixture', () => {
    const { spec, losses } = fixture('flowchart-platform.mmd', 'flow');
    flowIntegrity(spec);
    expect(spec.title).toBe('Del aviso de compra al camión');
    expect(spec.direction).toBe('down');
    const node = new Map(spec.nodes.map((n) => [n.id, n]));
    expect(node.size).toBe(15);
    expect(Object.fromEntries(spec.nodes.filter((n) => n.kind !== 'action').map((n) => [n.id, n.kind]))).toEqual({ aviso: 'start', cupo: 'decision', regla: 'note', salida: 'end' });
    expect(node.get('espera')).toMatchObject({ label: 'Turno siguiente', sub: 'se reprograma a las 6:00' });
    expect(node.get('stock')).toMatchObject({ label: 'Inventario', fill: '#d9f0ee', stroke: '#0f766e' });
    expect(spec.lanes).toEqual([
      expect.objectContaining({ id: 'picking', title: 'Recolección', nodes: ['lista', 'ronda', 'peso', 'stock'] }),
      expect.objectContaining({ id: 'empaque', title: 'Mesa de empaque', nodes: ['caja', 'guia', 'sello'] }),
      expect.objectContaining({ id: 'anden', title: 'Andén 4', nodes: ['fila', 'carga'] }),
    ]);
    expect(spec.edges).toHaveLength(14);
    expect(spec.edges.find((e) => e.from === 'cupo' && e.label === 'sí')).toMatchObject({ to: 'lista', kind: 'flow' });
    expect(spec.edges.find((e) => e.from === 'cupo' && e.label === 'no')).toMatchObject({ to: 'espera', kind: 'ret', color: '#be123c', weight: 3 });
    expect(spec.edges.filter((e) => e.weight === 'thick').map((e) => [e.from, e.to])).toEqual([['peso', 'caja'], ['peso', 'guia'], ['sello', 'fila']]);
    for (const piece of ['front-matter', 'invisibles', 'click', 'hexágono', 'anidados', 'redirigida']) expect(losses.join('\n')).toContain(piece);
  });

  it('puts the classes of the platform fixture on its nodes', () => {
    const { data } = importDiagram(readFileSync(join(FIXTURES, 'flowchart-platform.mmd'), 'utf8'), 'mermaid');
    expect(data).toMatchObject({
      styles: { '.manual': { fill: '#fde8c8', stroke: '#b45309', textColor: '#451a03' } },
      nodes: expect.arrayContaining([expect.objectContaining({ id: 'ronda', class: 'manual' }), expect.objectContaining({ id: 'caja', class: 'manual' })]),
    });
  });

  /** Drawings of a theatre, by the part of the drawing that they are about. */
  const CASES: Record<string, FlowCase[]> = {
    'what a link says': [
      {
        name: 'the strokes and lengths of a line',
        text: `flowchart LR
          taller --- bodega
          bodega -.-> tramoya
          tramoya ==> escena
          escena -----> foso
          foso -..- taller
          taller ==== escena`,
        nodes: ['taller', 'bodega', 'tramoya', 'escena', 'foso'],
        links: ['taller > bodega', 'bodega > tramoya', 'tramoya > escena', 'escena > foso', 'foso > taller', 'taller > escena'],
      },
      {
        name: 'words inside the line, also with a round or a crossed tip',
        text: `flowchart LR
          autor -- entrega --> director
          director -. "corrige (dos veces)" .-> autor
          director == aprueba ==> elenco
          elenco -- memoriza --- texto
          texto -- se guarda --o archivo
          texto -- se pierde --x basura`,
        nodes: ['autor', 'director', 'elenco', 'texto', 'archivo', 'basura'],
        links: [
          'autor > director: entrega',
          'director > autor: corrige (dos veces)',
          'director > elenco: aprueba',
          'elenco > texto: memoriza',
          'texto > archivo: se guarda',
          'texto > basura: se pierde',
        ],
      },
      {
        name: 'words between bars, after every kind of line and tip',
        text: `flowchart LR
          taquilla -->|vende| butaca
          taquilla ---| reserva |palco
          palco -.->|"avisa (por correo)"| abonado
          abonado ==>|paga| taquilla
          butaca o--o|vecina| palco
          palco x--x|nunca a la vez| ensayo`,
        nodes: ['taquilla', 'butaca', 'palco', 'abonado', 'ensayo'],
        links: [
          'taquilla > butaca: vende',
          'taquilla > palco: reserva',
          'palco > abonado: avisa (por correo)',
          'abonado > taquilla: paga',
          'butaca > palco: vecina',
          'palco > ensayo: nunca a la vez',
        ],
      },
      {
        name: 'a line of many steps, with groups on the way',
        text: `flowchart TB
          libreto & partitura --> lectura -- tres semanas --> ensayo ==> estreno & gira`,
        nodes: ['libreto', 'partitura', 'lectura', 'ensayo', 'estreno', 'gira'],
        links: ['libreto > lectura', 'partitura > lectura', 'lectura > ensayo: tres semanas', 'ensayo > estreno', 'ensayo > gira'],
      },
      {
        name: 'a group in front of another group',
        text: 'flowchart TB\n  violines & flautas & timbales --> atril & micrófono',
        nodes: ['violines', 'flautas', 'timbales', 'atril', 'micrófono'],
        links: ['violines > atril', 'violines > microfono', 'flautas > atril', 'flautas > microfono', 'timbales > atril', 'timbales > microfono'],
      },
      {
        name: 'names of links, and the movement that they get',
        text: `flowchart LR
          cabina luz1@--> foco luz2@==>|a tiempo| escena
          luz1@{ animate: true }
          luz2@{ animation: fast }`,
        nodes: ['cabina', 'foco', 'escena'],
        links: ['cabina > foco', 'foco > escena: a tiempo'],
      },
      {
        name: 'a node that comes back to itself',
        text: 'flowchart LR\n  ensayo -->|otra vez| ensayo --> estreno',
        nodes: ['ensayo', 'estreno'],
        links: ['ensayo > ensayo: otra vez', 'ensayo > estreno'],
      },
    ],

    'what a node says': [
      {
        name: 'signs of the syntax and letters of any alphabet',
        text: `flowchart LR
          función["Función [noche] (sala 2)"] --> 劇場[劇場の入口] --> bar("Café ☕ {abierto}")`,
        nodes: ['Función [noche] (sala 2)', '劇場の入口', 'Café ☕ {abierto}'],
        links: ['funcion > n', 'n > bar'],
      },
      {
        name: 'hours, addresses and arrows, on nodes and on links',
        text: `flowchart LR
          puertas["Puertas: 19:45"] -->|mapa: ver| sitio["https://teatro.example/sala?fila=3#platea"]
          sitio -- "3 --> 4" --> fila["Fila 3 --> fila 4"]
          fila --> asiento[Cambiar ==> asiento]`,
        nodes: ['Puertas: 19:45', 'https://teatro.example/sala?fila=3#platea', 'Fila 3 --> fila 4', 'Cambiar ==> asiento'],
        links: ['puertas > sitio: mapa: ver', 'sitio > fila: 3 --> 4', 'fila > asiento'],
      },
      {
        name: 'Markdown, also in two lines',
        text: 'flowchart LR\n  afiche["`**Hoy** se da _La vida_ *es sueño*`"] --> atril["`Atril\n  de **madera**`"]',
        nodes: ['Hoy se da La vida es sueño', 'Atril de madera'],
        links: ['afiche > atril'],
      },
      {
        name: 'the codes of signs',
        text: 'flowchart LR\n  entrada["Platea #quot;B#quot; a #36;12"] -->|2 #35; 1| equipo["Luz &amp; sonido"]',
        nodes: ['Platea "B" a $12', 'Luz & sonido'],
        links: ['entrada > equipo: 2 # 1'],
      },
      {
        name: 'Font Awesome icons before the words',
        text: 'flowchart LR\n  boleto["fa:fa-ticket Entrada"] --> guion(fas:fa-book Guion anotado) --> red{fab:fa-instagram ¿Publicar?}',
        nodes: ['Entrada', 'Guion anotado', '¿Publicar?'],
        links: ['boleto > guion', 'guion > red'],
      },
      {
        name: 'words that come after the first use of the node',
        text: `flowchart LR
          tel --> luz --> tel
          tel[Bajar el telón]
          luz[Encender la sala]`,
        nodes: ['Bajar el telón', 'Encender la sala'],
        links: ['tel > luz', 'luz > tel'],
      },
    ],

    'the outline of a node': [
      {
        name: 'straight and round brackets',
        text: `flowchart LR
          timbre((Inicio)) --> sala[Sala] --> palco(Palco) --> pausa([Intermedio])
          pausa --> coro[[Entrada del coro]] --> vestuario[(Vestuario)] --> cierre(((Aplauso)))`,
        nodes: ['Inicio', 'Sala', 'Palco', 'Intermedio', 'Entrada del coro', 'Vestuario', 'Aplauso'],
        kinds: ['start', 'action', 'action', 'action', 'action', 'action', 'end'],
        links: ['timbre > sala', 'sala > palco', 'palco > pausa', 'pausa > coro', 'coro > vestuario', 'vestuario > cierre'],
      },
      {
        name: 'brackets with corners and slants',
        text: `flowchart TB
          lleno{¿Sala llena?}
          foco{{Foco central}}
          apunte>Hablar más alto]
          rampa[/Rampa/]
          bajada[\\Bajada\\]
          grada[/Gradería\\]
          foso[\\Foso/]`,
        nodes: ['¿Sala llena?', 'Foco central', 'Hablar más alto', 'Rampa', 'Bajada', 'Gradería', 'Foso'],
        kinds: ['decision', 'action', 'note', 'action', 'action', 'action', 'action'],
      },
      {
        name: 'shapes called by their name',
        text: `flowchart LR
          prueba@{ shape: rounded, label: "Prueba de sonido" } --> eco@{ shape: diam, label: "¿Hay eco?" }
          eco -->|sí| panel & cortina
          panel@{ shape: doc, label: "Panel, 2 metros" }
          cortina@{ label: "Cortina (gruesa)" }
          idea@{ shape: comment, label: "Medir otra vez" }`,
        nodes: ['Prueba de sonido', '¿Hay eco?', 'Panel, 2 metros', 'Cortina (gruesa)', 'Medir otra vez'],
        kinds: ['action', 'decision', 'action', 'action', 'note'],
        links: ['prueba > eco', 'eco > panel: sí', 'eco > cortina: sí'],
      },
    ],

    'the frames around the nodes': [
      {
        name: 'every way to give a title',
        text: `flowchart TB
          subgraph camarines
            maquillar --> vestir
          end
          subgraph fondo [Detrás del telón]
            esperar
          end
          subgraph "Platea (piso 1)"
            sentarse
          end
          subgraph alto ["Balcón: piso 2"]
            mirar
          end
          vestir --> esperar`,
        nodes: ['maquillar', 'vestir', 'esperar', 'sentarse', 'mirar'],
        links: ['maquillar > vestir', 'vestir > esperar'],
        lanes: ['camarines: maquillar, vestir', 'Detrás del telón: esperar', 'Platea (piso 1): sentarse', 'Balcón: piso 2: mirar'],
      },
      {
        name: 'a frame inside another one',
        text: `flowchart TB
          subgraph edificio [El edificio]
            portería
            subgraph escenario
              telón --> tablas
            end
          end
          portería --> telón`,
        nodes: ['portería', 'telón', 'tablas'],
        links: ['telon > tablas', 'porteria > telon'],
        lanes: ['El edificio: porteria', 'escenario: telon, tablas'],
      },
      {
        name: 'a frame at the start and at the end of a link',
        text: `flowchart LR
          subgraph gira
            valpo --> talca
          end
          subgraph prensa
            radio
          end
          estreno --> gira
          gira -->|notas| prensa
          prensa --> balance`,
        nodes: ['valpo', 'talca', 'radio', 'estreno', 'balance'],
        links: ['valpo > talca', 'estreno > valpo', 'valpo > radio: notas', 'radio > balance'],
        lanes: ['gira: valpo, talca', 'prensa: radio'],
      },
    ],

    'what draws no node': [
      {
        name: 'settings before the header, and comments',
        text: `%%{init: {"theme": "dark", "flowchart": {"curve": "basis"}}}%%
          flowchart LR
          %% cartel --> ventana
          cartel --> vereda %% se cambia cada lunes

          vereda --> público`,
        nodes: ['cartel', 'vereda', 'público'],
        links: ['cartel > vereda', 'vereda > publico'],
      },
      {
        name: 'clicks',
        text: `flowchart LR
          programa --> reserva --> ayuda
          click programa "https://teatro.example/programa" "Ver el programa" _blank
          click reserva href "https://teatro.example/reserva"
          click ayuda call abrirAyuda()`,
        nodes: ['programa', 'reserva', 'ayuda'],
        links: ['programa > reserva', 'reserva > ayuda'],
      },
      {
        name: 'styles and classes, given in every way',
        text: `flowchart LR
          máscara:::frágil --> baúl[Baúl grande]:::pesado --> camión & bodega
          classDef frágil fill:#ede9fe,stroke:#6d28d9;
          classDef pesado,lento stroke-width:4px
          class camión,bodega lento
          style baúl fill:#ecfccb,color:#365314`,
        nodes: ['máscara', 'Baúl grande', 'camión', 'bodega'],
        links: ['mascara > baul', 'baul > camion', 'baul > bodega'],
      },
    ],

    'odd ways to write it': [
      {
        name: 'the graph header and statements in one line, split by semicolons',
        text: 'graph LR; telón-->escena; escena---foso;\nfoso==>orquesta["Orquesta; 30 sillas"];orquesta-->coro;',
        nodes: ['telón', 'escena', 'foso', 'Orquesta; 30 sillas', 'coro'],
        links: ['telon > escena', 'escena > foso', 'foso > orquesta', 'orquesta > coro'],
      },
      {
        name: 'a header with no direction',
        text: 'flowchart\n\n  acto1 --> acto2',
        nodes: ['acto1', 'acto2'],
        links: ['acto1 > acto2'],
      },
      {
        name: 'numbers, hyphens and dots in ids, with no spaces around the links',
        text: 'graph TD\n  fila-7-->asiento.21-.->2do_piso\n  2do_piso---fila-7',
        nodes: ['fila-7', 'asiento.21', '2do_piso'],
        links: ['fila-7 > asiento.21', 'asiento.21 > 2do_piso', '2do_piso > fila-7'],
      },
      {
        name: 'tabs in the place of spaces',
        text: 'flowchart\tLR\n\tactriz\t-->\tpapel[Papel\tprincipal]\n\tpapel\t-->|de\tmemoria|\tescena',
        nodes: ['actriz', 'Papel principal', 'escena'],
        links: ['actriz > papel', 'papel > escena: de memoria'],
      },
      {
        name: 'a node called End, which does not close its frame',
        text: `flowchart LR
          subgraph función
            saludo --> End[Fin de la función]
            End --> salida
          end
          salida --> calle`,
        nodes: ['saludo', 'Fin de la función', 'salida', 'calle'],
        links: ['saludo > End', 'End > salida', 'salida > calle'],
        lanes: ['función: saludo, End, salida'],
      },
    ],
  };

  for (const [group, cases] of Object.entries(CASES)) {
    describe(group, () => {
      it.each(cases)('reads $name', ({ text, nodes, kinds, links = [], lanes = [] }) => {
        const { spec } = flow(text);
        expect(spec.nodes.map((n) => [n.label, n.sub].filter(Boolean).join(' '))).toEqual(nodes);
        if (kinds) expect(spec.nodes.map((n) => n.kind)).toEqual(kinds);
        expect(spec.edges.map((e) => `${e.from} > ${e.to}${e.label ? `: ${e.label}` : ''}`)).toEqual(links);
        expect((spec.lanes ?? []).map((l) => `${l.title}: ${l.nodes.join(', ')}`)).toEqual(lanes);
      });
    });
  }

  it('maps link styles to edge kinds', () => {
    const { spec } = flow('flowchart LR\n a --> b\n b --- c\n c -.-> d\n d <--> e\n e <-- f');
    expect(spec.edges.map((e) => [e.from, e.to, e.kind])).toEqual([
      ['a', 'b', 'flow'],
      ['b', 'c', 'plain'],
      ['c', 'd', 'ret'],
      ['d', 'e', 'both'],
      ['f', 'e', 'flow'],
    ]);
  });

  it('reads a bar inside the quotes of a label, and keeps the count of linkStyle', () => {
    const { spec, losses } = flow('flowchart LR\n  a -->|"|x|"| b\n  b -->|no| c\n  linkStyle 1 stroke:#ff0000');
    expect(losses).toEqual([]);
    expect(spec.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(spec.edges.map((e) => [e.from, e.to, e.label, e.color])).toEqual([['a', 'b', '|x|', undefined], ['b', 'c', 'no', '#ff0000']]);
  });

  it('infers start/end from terminal shapes and degree', () => {
    const { spec } = flow('flowchart TD\n s(( )) --> a[Hacer]\n a --> f((( )))\n a --> x([Fin])\n a --> fk@{ shape: fork, label: "" }');
    const kinds = Object.fromEntries(spec.nodes.map((n) => [n.id, n.kind]));
    expect(kinds).toMatchObject({ s: 'start', a: 'action', f: 'end', x: 'end', fk: 'fork' });
  });

  it('maps directions and notes RL/BT as losses', () => {
    expect(flow('flowchart LR\n a-->b').spec.direction).toBe('right');
    const rl = flow('flowchart RL\n a-->b');
    expect(rl.spec.direction).toBe('right');
    expect(rl.losses.join()).toContain('RL');
    expect(flow('graph BT\n a-->b').losses.join()).toContain('BT');
  });

  it('keeps lane and node ids apart and redirects edges to nested subgraphs', () => {
    const { spec, losses } = flow('flowchart LR\n x --> outer\n subgraph outer\n subgraph inner\n a --> b\n end\n end\n subgraph a2[A dos]\n a\n end');
    expect(spec.edges).toContainEqual({ from: 'x', to: 'a', kind: 'flow' });
    expect(spec.lanes?.map((l) => l.id)).toEqual(['inner']);
    expect(losses.join('\n')).toContain('anidados');
  });

  it('throws in Spanish when there are no nodes', () => {
    expect(() => importDiagram('flowchart LR\n%% nada', 'mermaid')).toThrow(/no tiene nodos/);
  });
});

describe('Mermaid sequenceDiagram', () => {
  it('imports the checkout fixture', () => {
    const { spec, losses } = fixture('sequence-checkout.mmd', 'sequence');
    expect(spec.title).toBe('Checkout con pago');
    expect(spec.autonumber).toBe(true);
    expect(spec.participants.map((p) => [p.id, p.kind, p.label])).toEqual([
      ['C', 'actor', 'Cliente'],
      ['W', 'participant', 'Web'],
      ['API', 'participant', 'Orders API'],
      ['DB', 'database', 'DB'],
      ['Pay', 'participant', 'Pay'],
      ['Mail', 'participant', 'Mail'],
      ['Push', 'participant', 'Push'],
      ['Audit', 'participant', 'Auditoría'],
    ]);
    const steps = spec.steps;
    expect(steps[0]).toEqual({ note: 'Inicia la compra', over: ['C'], side: 'right' });
    expect(steps[1]).toEqual({ from: 'C', to: 'W', label: 'Confirmar carrito', kind: 'sync', activate: true });
    expect(steps[4]).toMatchObject({ from: 'DB', to: 'API', kind: 'reply', label: 'id' });
    expect(steps[5]).toMatchObject({ block: 'alt', label: 'pago aprobado', else: [{ label: 'rechazado' }] });
    expect(steps[6]).toMatchObject({ block: 'loop', label: 'cada 5 s' });
    expect(steps[7]).toMatchObject({ block: 'par', label: 'notificar', else: [{ steps: [{ from: 'API', to: 'Push', kind: 'async' }] }] });
    expect(steps[8]).toMatchObject({ from: 'API', to: 'Audit', kind: 'create' });
    expect(steps[9]).toMatchObject({ from: 'API', to: 'Audit', kind: 'destroy' });
    expect(steps[10]).toMatchObject({ from: 'API', to: 'W', kind: 'reply', deactivate: true, activate: true });
    expect(steps[12]).toEqual({ note: 'Fin del flujo', over: ['W', 'API'], side: 'over' });
    expect(steps[13]).toMatchObject({ from: 'C', to: 'W', label: 'Ver estado' });
    expect(losses.join('\n')).toContain('rect');
  });

  it('handles aliases with spaces, critical/option, break and unknown lines', () => {
    const { spec, losses } = load(
      'sequenceDiagram\n participant A as Servicio A\n A->>John Doe: hola\n critical conexión\n  A->>DB: abrir\n option timeout\n  A->>A: reintentar\n end\n break falla\n  A--)John Doe: aviso\n end\n ???',
    );
    const s = as(spec, 'sequence');
    expect(s.participants.map((p) => p.id)).toEqual(['A', 'John_Doe', 'DB']);
    expect(s.participants[1]?.label).toBe('John Doe');
    expect(s.steps[1]).toMatchObject({ block: 'critical', label: 'conexión', else: [{ label: 'timeout' }] });
    expect(s.steps[2]).toMatchObject({ block: 'break', steps: [{ kind: 'async' }] });
    expect(losses.join()).toContain('???');
  });

  it('reads every form of a participant declaration', () => {
    const { spec, losses } = load(
      `sequenceDiagram
        participant Tienda
        ACTOR Vendedor As Ana #amp; Luis<br/>caja 2
        participant Stock@{ "type": "database" } as Existencias
        participant Avisos@{ type: queue }
        participant Fotos@{ 'type': 'collections' }
        actor Correo@{ "type": "boundary" }
        participant Robot@{ "type": "actor" }
        actor Reglas@{ "type": "control" } as Reglas
        participant Tienda as Otra
        Create Participant Boleta@{ "type": "database" } as Boleta del día
        Tienda->>Boleta: emitir
        Tienda->>Boleta: reimprimir`,
    );
    const s = as(spec, 'sequence');
    expect(s.participants.map((p) => [p.id, p.kind, p.label])).toEqual([
      ['Tienda', 'participant', 'Tienda'],
      ['Vendedor', 'actor', 'Ana & Luis caja 2'],
      ['Stock', 'database', 'Existencias'],
      ['Avisos', 'queue', 'Avisos'],
      ['Fotos', 'database', 'Fotos'],
      ['Correo', 'external', 'Correo'],
      ['Robot', 'actor', 'Robot'],
      ['Reglas', 'participant', 'Reglas'],
      ['Boleta', 'database', 'Boleta del día'],
    ]);
    expect(s.steps).toEqual([
      { from: 'Tienda', to: 'Boleta', label: 'emitir', kind: 'create' },
      { from: 'Tienda', to: 'Boleta', label: 'reimprimir', kind: 'sync' },
    ]);
    expect(losses).toEqual(['Tipo de participante "control" dibujado como participante normal.']);
  });

  it('leaves out of the data a label equal to the id', () => {
    const { data } = importDiagram('sequenceDiagram\n participant Caja as Caja\n participant Bodega as La bodega', 'mermaid');
    expect(data).toMatchObject({ participants: [{ id: 'Caja', kind: 'participant' }, { id: 'Bodega', kind: 'participant', label: 'La bodega' }] });
    expect(JSON.stringify(data)).not.toContain('"label":"Caja"');
  });
});

describe('Mermaid stateDiagram', () => {
  it('imports the order fixture', () => {
    const { spec, losses } = fixture('state-order.mmd', 'state');
    expect(spec.direction).toBe('right');
    const top = new Map(spec.states.map((s) => [s.id, s]));
    expect(top.get('start')?.kind).toBe('start');
    expect(top.get('end')?.kind).toBe('end');
    expect(top.get('Pendiente')?.label).toBe('Pendiente de pago');
    expect(top.get('check')?.kind).toBe('choice');
    expect(top.get('split')?.kind).toBe('fork');
    expect(top.get('merge')?.kind).toBe('join');
    expect(top.get('Cancelado')?.note).toBe('se libera el stock');
    expect(top.get('Devuelto')?.note).toBe('requiere revisión manual');
    const pagado = top.get('Pagado');
    expect(pagado?.states.map((s) => [s.id, s.kind])).toEqual([
      ['Pagado_start', 'start'],
      ['Preparando', 'state'],
      ['Enviado', 'state'],
      ['Pagado_end', 'end'],
    ]);
    expect(pagado?.states[1]).toMatchObject({ entry: 'reservar stock', exit: 'liberar reservas' });
    expect(spec.transitions).toContainEqual({ from: 'Borrador', to: 'Pendiente', label: 'confirmar', kind: 'flow' });
    expect(spec.transitions).toContainEqual({ from: 'Enviado', to: 'Pagado_end', kind: 'flow' });
    expect(spec.transitions.filter((t) => t.to === 'end')).toHaveLength(2);
    expect(losses).toEqual([]);
  });

  it('reads stateDiagram v1 with descriptions and concurrency', () => {
    const { spec, losses } = load('stateDiagram\n [*] --> Activo\n Activo : el sistema corre\n state Activo {\n  a --> b\n  --\n  c --> d\n }');
    const s = as(spec, 'state');
    expect(s.states.find((x) => x.id === 'Activo')).toMatchObject({ label: 'el sistema corre' });
    expect(s.states.find((x) => x.id === 'Activo')?.states.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(losses.join()).toContain('concurrentes');
  });
});

describe('Mermaid erDiagram', () => {
  it('imports the shop fixture with cardinalities, keys and aliases', () => {
    const { spec, losses } = fixture('er-shop.mmd', 'er');
    const ent = new Map(spec.entities.map((e) => [e.id, e]));
    expect(ent.get('CUSTOMER')?.columns).toEqual([
      { name: 'id', type: 'string', key: 'pk' },
      { name: 'name', type: 'string', note: 'nombre completo' },
      { name: 'email', type: 'string', key: 'uk' },
    ]);
    expect(ent.get('ORDER')?.columns[2]).toEqual({ name: 'total', type: 'decimal(10,2)' });
    expect(ent.get('PRODUCT')?.label).toBe('Producto');
    expect(ent.has('LINE-ITEM')).toBe(true);
    expect(spec.relations).toEqual([
      { from: 'CUSTOMER', to: 'ORDER', fromCard: 'one', toCard: 'zero-many', identifying: true, label: 'places' },
      { from: 'ORDER', to: 'LINE-ITEM', fromCard: 'one', toCard: 'many', identifying: true, label: 'contains' },
      { from: 'CUSTOMER', to: 'DELIVERY-ADDRESS', fromCard: 'many', toCard: 'many', identifying: false, label: 'uses' },
      { from: 'PRODUCT', to: 'LINE-ITEM', fromCard: 'zero-one', toCard: 'zero-many', identifying: true, label: 'listed in' },
      { from: 'ORDER', to: 'COUPON', fromCard: 'zero-many', toCard: 'zero-one', identifying: false },
      { from: 'CUSTOMER', to: 'INVOICE', fromCard: 'one', toCard: 'zero-many', identifying: true, label: 'receives' },
    ]);
    expect(losses.join()).toContain('varias claves');
  });
});

describe('Mermaid classDiagram', () => {
  it('imports the shop fixture: parent is "to", whole is "from"', () => {
    const { spec, losses } = fixture('class-shop.mmd', 'class');
    const cls = new Map(spec.classes.map((c) => [c.id, c]));
    expect(cls.get('Animal')).toMatchObject({ stereotype: 'abstract', attributes: ['+String name', '+int age'], methods: ['+makeSound() void'] });
    expect(cls.get('Repository')).toMatchObject({ label: 'Repository<T>', stereotype: 'interface' });
    expect(cls.get('Dog')).toMatchObject({ attributes: ['+String breed'], methods: ['+fetch() bool'] });
    expect(cls.get('DogRepository')?.stereotype).toBe('service');
    const rel = spec.relations.map((r) => [r.from, r.to, r.kind]);
    expect(rel).toEqual([
      ['Dog', 'Animal', 'inheritance'],
      ['Cat', 'Animal', 'inheritance'],
      ['DogRepository', 'Repository', 'implementation'],
      ['Car', 'Wheel', 'composition'],
      ['Team', 'Player', 'aggregation'],
      ['Owner', 'Dog', 'association'],
      ['DogRepository', 'Dog', 'dependency'],
      ['A', 'B', 'association'],
      ['Invoice', 'Payment', 'association'],
    ]);
    expect(spec.relations[3]).toMatchObject({ fromCard: '1', toCard: '4', label: 'tiene' });
    expect(spec.namespaces).toEqual([{ id: 'Billing', title: 'Billing', classes: ['Invoice', 'Payment'] }]);
    expect(spec.direction).toBe('right');
    expect(losses.join()).toContain('notas');
  });
});

describe('Mermaid mindmap', () => {
  it('builds the tree from indentation', () => {
    const { spec, losses } = fixture('mindmap-plan.mmd', 'mindmap');
    expect(spec.root.label).toBe('Plan 2027');
    expect(spec.root.children.map((c) => c.label)).toEqual(['Producto', 'Tecnología', 'Personas']);
    expect(spec.root.children[0]?.children.map((c) => c.label)).toEqual(['Catálogo', 'Precios dinámicos']);
    expect(spec.root.children[1]?.children[0]?.children.map((c) => c.label)).toEqual(['Cloud Run', 'Cloud SQL']);
    expect(spec.root.children[1]?.children[1]?.label).toBe('Observabilidad');
    expect(losses.join()).toContain('::icon');
  });
});

describe('Mermaid gitGraph', () => {
  it('imports the release fixture', () => {
    const { spec, losses } = fixture('gitgraph-release.mmd', 'gitgraph');
    expect(spec.mainBranch).toBe('trunk');
    expect(spec.direction).toBe('down');
    expect(spec.actions).toEqual([
      { do: 'commit', id: 'init', kind: 'normal' },
      { do: 'commit', id: 'base', tag: 'v0.1', kind: 'normal' },
      { do: 'branch', name: 'develop' },
      { do: 'checkout', name: 'develop' },
      { do: 'commit', id: 'feat-a', message: 'feature A', kind: 'normal' },
      { do: 'branch', name: 'feature/login' },
      { do: 'checkout', name: 'feature/login' },
      { do: 'commit', kind: 'highlight' },
      { do: 'checkout', name: 'develop' },
      { do: 'merge', name: 'feature/login', id: 'm1', tag: 'v0.2' },
      { do: 'checkout', name: 'trunk' },
      { do: 'commit', id: 'hotfix', kind: 'reverse' },
      { do: 'cherry-pick', id: 'feat-a' },
      { do: 'merge', name: 'develop' },
    ]);
    expect(losses.join()).toContain('order');
    expect(losses.join()).not.toContain('init');
  });
});

describe('Mermaid gantt', () => {
  it('imports the plan fixture with custom date format', () => {
    const { spec, losses } = fixture('gantt-plan.mmd', 'gantt');
    expect(spec.title).toBe('Plan de implementación');
    expect(spec.workdays).toBe(true);
    const [design, build] = spec.sections;
    expect(design?.tasks.map((t) => [t.id, t.status])).toEqual([
      ['relev', 'done'],
      ['modelo', 'done'],
      ['contrato', 'active'],
      ['diseno', 'planned'],
    ]);
    expect(design?.tasks[0]).toMatchObject({ start: '2026-11-02', duration: '2w' });
    expect(design?.tasks[3]).toMatchObject({ milestone: true, after: ['modelo', 'contrato'] });
    expect(design?.tasks[3]?.duration).toBeUndefined();
    expect(build?.tasks[0]).toMatchObject({ id: 'ingest', status: 'risk', after: 'diseno', duration: '3w' });
    expect(build?.tasks[1]).toMatchObject({ id: 'server', end: '2027-01-15' });
    expect(build?.tasks[2]).toMatchObject({ name: 'Pruebas', after: 'server', duration: '5d' });
    expect(losses.join()).toContain('eje');
  });

  it('converts hour and month durations and rejects a first task without start', () => {
    const { spec, losses } = load('gantt\n dateFormat YYYY-MM-DD\n A :a, 2026-01-01, 12h\n B :b, after a, 1M');
    const g = as(spec, 'gantt');
    expect(g.sections[0]?.title).toBe('Tareas');
    expect(g.sections[0]?.tasks.map((t) => t.duration)).toEqual(['1d', '30d']);
    expect(losses.join('\n')).toMatch(/1 día[\s\S]*30 días/);
    expect(() => importDiagram('gantt\n section S\n A :3d', 'mermaid')).toThrow(/no tiene fecha de inicio/);
  });

  it('imports excluded dates as holidays', () => {
    const { spec, losses } = load('gantt\n dateFormat YYYY-MM-DD\n excludes weekends, 2026-12-25 2027-01-01, sunday\n A :a, 2026-12-21, 3d');
    const g = as(spec, 'gantt');
    expect(g.workdays).toBe(true);
    expect(g.holidays).toEqual(['2026-12-25', '2027-01-01']);
    expect(losses.join('\n')).toMatch(/excludes/);
  });
});

describe('Mermaid charts', () => {
  it('imports pie charts', () => {
    const { spec } = fixture('pie-ventas.mmd', 'chart');
    expect(spec).toMatchObject({ kind: 'pie', title: 'Ventas por canal', categories: ['Tienda', 'Web', 'App móvil'], showValues: true });
    expect(spec.series[0]?.values).toEqual([55.5, 30, 14.5]);
    expect(as(load('pie\n "A" : 1').spec, 'chart').showValues).toBe(false);
  });

  it('imports xychart-beta', () => {
    const { spec, losses } = fixture('xychart-ventas.mmd', 'chart');
    expect(spec).toMatchObject({ kind: 'bar', title: 'Ventas 2026', unit: 'MM CLP', yMin: 0, yMax: 120, categories: ['ene', 'feb', 'mar', 'abr 2026'] });
    expect(spec.series.map((s) => s.values)).toEqual([
      [50, 60, 75, 90],
      [45, 58, 80, 100],
    ]);
    expect(losses.join()).toContain('mezcladas');
    const h = as(load('xychart-beta horizontal\n bar [1, 2]').spec, 'chart');
    expect(h.kind).toBe('hbar');
    expect(h.categories).toEqual(['1', '2']);
    expect(as(load('xychart-beta\n x-axis [a, b]\n line [1, 2]').spec, 'chart').kind).toBe('line');
  });
});

describe('Mermaid architecture-beta', () => {
  it('imports groups, services, icons and junctions', () => {
    const { spec, losses } = fixture('architecture-gcp.mmd', 'architecture');
    expect(spec.nodes.map((n) => n.id)).toEqual(['users', 'legacy']);
    expect(spec.nodes[0]?.icon).toBe('network');
    const gcp = spec.zones[0];
    expect(gcp).toMatchObject({ id: 'gcp', title: 'GCP' });
    expect(gcp?.nodes.map((n) => [n.id, n.icon])).toEqual([
      ['lb', 'server'],
      ['files', 'bucket'],
    ]);
    const vpc = gcp?.zones[0];
    expect(vpc?.title).toBe('VPC privada');
    expect(vpc?.nodes.find((n) => n.id === 'api')?.stereotype).toBe('GCP · contenedores serverless');
    expect(vpc?.nodes.find((n) => n.id === 'db')?.icon).toBe('si:postgresql');
    expect(vpc?.nodes.find((n) => n.id === 'cache')?.icon).toBe('si:redis');
    expect(spec.edges).toEqual(
      expect.arrayContaining([
        { from: 'users', to: 'lb', kind: 'flow' },
        { from: 'api', to: 'files', kind: 'both' },
        { from: 'legacy', to: 'api', kind: 'flow' },
        { from: 'api', to: 'db', kind: 'plain' },
        { from: 'api', to: 'cache', kind: 'plain' },
      ]),
    );
    expect(spec.edges.some((e) => e.from === 'j1' || e.to === 'j1')).toBe(false);
    for (const fragment of ['junction', 'mainframe', '{group}']) expect(losses.join('\n')).toContain(fragment);
  });
});

describe('Mermaid front-matter and errors', () => {
  it('reads accTitle/accDescr and rejects unsupported diagram types', () => {
    const { spec } = load('flowchart LR\n accTitle: Título accesible\n accDescr { Una descripción\n larga }\n a --> b');
    expect(spec.title).toBe('Título accesible');
    expect(spec.lead).toBe('Una descripción larga');
    expect(() => importDiagram('journey\n title x', 'mermaid')).toThrow(/"journey" no se puede importar/);
    expect(() => importDiagram('   \n%% solo comentario', 'mermaid')).toThrow(/vacío/);
  });
});

describe('what Mermaid reads and was lost', () => {
  it('keeps groups that are inside each other, and says which one came out', () => {
    const { spec, losses } = load('architecture-beta\n  group a(cloud)[A] in b\n  group b(cloud)[B] in a\n  group c(cloud)[C] in c\n  service s(server)[S] in a\n  service t(server)[T] in c\n  s:R --> L:t\n');
    const { zones, edges } = as(spec, 'architecture');
    expect(zones).toMatchObject([{ id: 'b', zones: [{ id: 'a', nodes: [{ id: 's' }] }] }, { id: 'c', nodes: [{ id: 't' }] }]);
    expect(edges).toHaveLength(1);
    expect(losses.filter((loss) => loss.includes('a la vez lo contiene'))).toHaveLength(2);
  });

  it('reads several messages of a line, and leaves the text that only has a semicolon', () => {
    const { spec, losses } = load('sequenceDiagram\n  participant A; participant B\n  A->>B: hi; B->>A: yo;\n  A->>B: wait; then go\n  A->>B: one#59; two &amp; "x; A->>B"\n');
    expect(as(spec, 'sequence').steps).toMatchObject([{ label: 'hi' }, { from: 'B', to: 'A', label: 'yo' }, { label: 'wait; then go' }, { label: 'one; two & "x; A->>B"' }]);
    expect(losses).toEqual([]);
  });

  it('puts a note over all the participants it names', () => {
    const { spec } = load('sequenceDiagram\n  participant A\n  participant B\n  participant C\n  Note over A,C,B: all\n');
    expect(as(spec, 'sequence').steps).toMatchObject([{ note: 'all', over: ['A', 'C'] }]);
  });

  it('reads class names in any letters or in backticks, and classes of one line', () => {
    const { spec, losses } = load('classDiagram\n  class Categoría {\n    +name: string\n  }\n  class `My Class` { +x int }\n  Categoría <|-- `My Class` : is\n  `My Class` : +save()\n  <<service>> Categoría\n');
    const { classes, relations } = as(spec, 'class');
    expect(classes).toMatchObject([
      { id: 'Categoria', label: 'Categoría', stereotype: 'service', attributes: ['+name: string'] },
      { id: 'My_Class', label: 'My Class', attributes: ['+x int'], methods: ['+save()'] },
    ]);
    expect(relations).toMatchObject([{ from: 'My_Class', to: 'Categoria', kind: 'inheritance', label: 'is' }]);
    expect(losses).toEqual([]);
  });

  it('reads entities in any letters, their notes with codes, and those of one line', () => {
    const { spec, losses } = load('erDiagram\n  Categoría ||--o{ p : has\n  Categoría {\n    int id PK "the #quot;key#quot;"\n  }\n  p { string n PK "its name" int m }\n');
    expect(as(spec, 'er').entities).toMatchObject([
      { id: 'Categoria', label: 'Categoría', columns: [{ name: 'id', key: 'pk', note: 'the "key"' }] },
      { id: 'p', columns: [{ name: 'n', type: 'string', key: 'pk', note: 'its name' }, { name: 'm', type: 'int' }] },
    ]);
    expect(losses).toEqual([]);
  });

  it('keeps a text of several lines in one topic of a mindmap', () => {
    const { spec } = load('mindmap\n  root\n    a["`first **line**\n    second line`"]\n    b["`never closed\n    c\n');
    expect(as(spec, 'mindmap').root.children.map((child) => child.label)).toEqual(['first line second line', expect.stringContaining('never closed'), 'c']);
  });

  it('reads the message of a commit written alone', () => {
    const { spec } = load('gitGraph\n  commit "first"\n  commit id: "x" "second" tag: "v1"\n  commit id: "y"\n');
    expect(as(spec, 'gitgraph').actions).toEqual([{ do: 'commit', message: 'first', kind: 'normal' }, { do: 'commit', id: 'x', message: 'second', tag: 'v1', kind: 'normal' }, { do: 'commit', id: 'y', kind: 'normal' }]);
  });

  it.each<[string, [string, string, string?, string?][], string[]]>([
    ['string id PK,FK, string name "x"', [['id', 'string', 'pk'], ['name', 'string', undefined, 'x']], ['PK, FK']],
    ['string id PK; string name;', [['id', 'string', 'pk'], ['name', 'string']], []],
    ['string id, decimal(10,2) total UK "a; b, c" int n', [['id', 'string'], ['total', 'decimal(10,2)', 'uk', 'a; b, c'], ['n', 'int']], []],
    ['string', [], ['"string"']],
    ['string id PK string', [['id', 'string', 'pk']], ['"string"']],
    ['"note" string id', [['id', 'string']], ['"note"']],
  ])('reads the columns of an entity of one line: %s', (body, columns, told) => {
    const { spec, losses } = load(`erDiagram\n  A { ${body} }\n`);
    expect(as(spec, 'er').entities[0]?.columns.map((c) => [c.name, c.type, c.key, c.note])).toEqual(columns.map(([name, type, key, note]) => [name, type, key, note]));
    expect(losses).toEqual(told.map((text) => expect.stringContaining(text)));
  });

  it.each([
    ['a long word', `A {${'x'.repeat(100_000)}}`],
    ['open brackets', `A {${'(x'.repeat(50_000)}}`],
    ['open quotes', `A {${'x "'.repeat(33_333)}}`],
    ['blanks', `A {${'\u00a0\t '.repeat(33_333)}x{`],
  ])('answers at once to an entity of one line with %s', (_name, line) => {
    const start = performance.now();
    importDiagram(`erDiagram\n${line}\nB { int id }`, 'mermaid');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

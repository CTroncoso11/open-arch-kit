import { describe, expect, it } from 'vitest';
import { DiagramSpecSchema, type DiagramSpecInput } from 'oak-format/engine/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { convertTo } from '../../convert-to.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { importDiagram } from '../index.js';
import { exportMermaid } from './index.js';

const run = (input: DiagramSpecInput): { lines: string[]; losses: string[] } => {
  const { text, losses } = exportMermaid(DiagramSpecSchema.parse(input));
  return { lines: text.split('\n').map((l) => l.trim()), losses };
};

const nodes = [{ id: 'a' }, { id: 'b' }];

describe('connector styles in Mermaid', () => {
  it('maps line and weight to the Mermaid arrows', () => {
    const { lines } = run({
      type: 'flow',
      nodes,
      edges: [
        { from: 'a', to: 'b', line: 'dashed' },
        { from: 'a', to: 'b', weight: 'thick' },
        { from: 'a', to: 'b', kind: 'both', line: 'dotted' },
        { from: 'a', to: 'b', kind: 'plain', weight: 'thick' },
        { from: 'a', to: 'b', kind: 'ret', line: 'solid' },
      ],
    });
    expect(lines).toEqual(expect.arrayContaining(['a -.-> b', 'a ==> b', 'a <-.-> b', 'a === b', 'a --> b']));
  });

  it('writes colour, weight and dots as linkStyle lines by link order', () => {
    const { lines, losses } = run({
      type: 'flow',
      nodes,
      edges: [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'b', color: 'red', weight: 'thin' },
        { from: 'a', to: 'b', line: 'dotted', color: '#7C3AED' },
      ],
    });
    expect(lines).toContain('linkStyle 1 stroke:#b23a48,stroke-width:1px');
    expect(lines).toContain('linkStyle 2 stroke:#7c3aed,stroke-dasharray:2 4');
    expect(lines.some((l) => l.startsWith('linkStyle 0'))).toBe(false);
    expect(losses).toEqual([]);
  });

  it('reports shadow, turn and movement, which Mermaid has no words for', () => {
    const lost = [expect.stringContaining('"motion"'), expect.stringContaining('"shadow"')];
    expect(run({ type: 'flow', nodes: [{ id: 'a', rotate: 30 }, { id: 'b' }], edges: [{ from: 'a', to: 'b', speed: 'fast' }] }).losses).toEqual(lost);
    expect(run({ type: 'er', entities: [{ id: 'a', shadow: 'soft' }], relations: [{ from: 'a', to: 'a', motion: 'dot' }] }).losses).toEqual(lost);
    expect(run({ type: 'state', states: [{ id: 'a', shadow: 'soft' }], transitions: [{ from: 'a', to: 'a', motion: 'none' }] }).losses).toEqual(lost);
  });

  it('reports the route, which Mermaid cannot set per link', () => {
    const { losses } = run({ type: 'flow', nodes, edges: [{ from: 'a', to: 'b', route: 'curved' }] });
    expect(losses).toEqual([expect.stringContaining('"route"')]);
  });

  it('keeps the old lossy mapping of kinds when no style field is set', () => {
    const { lines, losses } = run({ type: 'flow', nodes, edges: [{ from: 'a', to: 'b', kind: 'risk' }] });
    expect(lines).toContain('a ==> b');
    expect(losses).toEqual([expect.stringContaining('riesgo')]);
  });

  it('reports node colours and styles that architecture-beta and state diagrams cannot hold', () => {
    const arch = run({ type: 'architecture', nodes: [{ id: 'a', title: 'A', fill: '#ffffff' }, { id: 'b', title: 'B' }], edges: [{ from: 'a', to: 'b', color: 'red' }] });
    expect(arch.losses).toEqual(expect.arrayContaining([expect.stringContaining('"fill"'), expect.stringContaining('estilos de conexión')]));
    const state = run({ type: 'state', states: [{ id: 'a' }, { id: 'b' }], transitions: [{ from: 'a', to: 'b', line: 'dashed' }] });
    expect(state.losses).toEqual([expect.stringContaining('estilos de conexión')]);
  });

  it('keeps the link styles when architecture falls back to a flowchart', () => {
    const { lines } = run({ type: 'architecture', nodes: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], edges: [{ from: 'a', to: 'b', label: 'x', color: 'blue' }] });
    expect(lines).toContain('linkStyle 0 stroke:#2f6db5');
  });
});

/** A diagram in Oak text, exported with the styles it was written with. */
function styled(oak: string): { lines: string[]; losses: string[]; data: unknown } {
  const { data, errors } = parseOak(oak);
  expect(errors).toEqual([]);
  const { text, losses } = convertTo(data, 'mermaid');
  return { lines: text.split('\n').map((l) => l.trim()), losses, data };
}

const LOOK = `
color marca "#c33c00"
style node [stroke: gray, shadow: soft]
style .critico [fill: "#fde8e8", stroke: marca, weight: 2.5]
style .en-duda [line: dashed, opacity: 0.5, font: mono]
`;

describe('styles in Mermaid', () => {
  it('flow: default, classes in their order, own fields and links', () => {
    const { lines, losses } = styled(`flow right format 2${LOOK}style .pago [color: marca, weight: 3.5]
a "A" [class: critico]
b "B" [class: [en-duda, critico], textColor: "#111111", weight: thick]
c "C" [line: solid, shadow: none]
a -> b [class: pago, opacity: 0.4]
b -> c`);
    expect(lines.slice(1)).toEqual([
      'a["A"]',
      'b["B"]',
      'c["C"]',
      'a --> b',
      'b --> c',
      'class a,b critico',
      'class b en_duda',
      'classDef default stroke:#576b6e',
      'classDef critico fill:#fde8e8,stroke:#c33c00,stroke-width:2.5px',
      'classDef en_duda opacity:0.5,stroke-dasharray:6 4,font-family:monospace',
      'classDef pago stroke-width:3.5px',
      'style b color:#111111,stroke-width:2.4px',
      'style c stroke-dasharray:0',
      'linkStyle 0 stroke:#c33c00,stroke-width:3.5px,opacity:0.4',
      '',
    ]);
    expect(losses).toEqual([expect.stringContaining('en-duda → en_duda'), expect.stringMatching(/: shadow\./)]);
  });

  it('architecture: writes a flowchart, because architecture-beta has no styles', () => {
    const { lines, losses } = styled(`architecture right format 2${LOOK}
zone nube "Nube"
  api "API" [class: critico]
db "BD"
api -> db`);
    expect(lines).toEqual(expect.arrayContaining(['flowchart LR', 'class api critico', 'classDef default stroke:#576b6e']));
    expect(losses[0]).toContain('no admite estilos');
  });

  it('state: the base style is a class of every state, because Mermaid refuses "classDef default" there', () => {
    const { lines, losses } = styled(`state format 2${LOOK}
start i
state A "A" [class: critico]
state B "B" [opacity: 0.5]
i -> A
A -> B [color: red]`);
    expect(lines).toEqual(expect.arrayContaining(['class A,B node', 'classDef node stroke:#576b6e', 'class A critico', 'style B opacity:0.5']));
    expect(lines.join()).not.toContain('default');
    expect(losses.at(-1)).toMatch(/: shadow, color\./);
  });

  it('class: uses cssClass, and never starts with a property that has a hyphen', () => {
    const { lines, losses } = styled(`class format 2${LOOK}
class A "A" [class: critico]
class B "B" [weight: 5]
A --> B [weight: 3]`);
    expect(lines).toEqual(expect.arrayContaining(['cssClass "A" critico', 'classDef default stroke:#576b6e', 'style B cursor:default,stroke-width:5px']));
    expect(losses.at(-1)).toMatch(/: shadow, weight\./);
  });

  it('er: writes what Mermaid draws in an entity, with whole numbers, which are the only ones it reads there', () => {
    const { lines, losses } = styled(`er format 2${LOOK}
entity A "A" [class: critico, fontSize: 13.5]
entity B "B" [opacity: 0.5, dash: [4, 2], weight: 0.5]
A ||--o{ B [color: red]`);
    expect(lines).toEqual(expect.arrayContaining(['class A critico', 'classDef default stroke:#576b6e', 'classDef critico fill:#fde8e8,stroke:#c33c00,stroke-width:3px', 'classDef en_duda font-family:monospace', 'style A font-size:14px', 'style B stroke-width:1px']));
    expect(losses.slice(1)).toEqual([expect.stringMatching(/: weight, fontSize\./), expect.stringMatching(/: line, opacity, shadow, dash, color\./)]);
  });

  it('changes the names that Mermaid keeps for itself', () => {
    const { lines } = styled('flow format 2\nstyle .end [fill: teal]\nstyle .default [fill: red]\na "A" [class: [end, default]]');
    expect(lines).toEqual(expect.arrayContaining(['class a end_', 'class a default_', 'classDef end_ fill:#0b4f59', 'classDef default_ fill:#b23a48']));
  });

  it('er: changes the names that are words of its relations too', () => {
    const { lines } = styled('er format 2\nstyle .many [fill: teal]\nentity A "A" [class: many]');
    expect(lines).toEqual(expect.arrayContaining(['class A many_', 'classDef many_ fill:#0b4f59']));
  });

  it('comes back from Mermaid with the same look', () => {
    const { lines, data } = styled(`flow right format 2${LOOK}style .borrador [dash: [8, 4, 2, 4], radius: 14, fontSize: 18, font: serif]
a "A" [class: critico]
b "B" [class: en-duda, textColor: "#111111"]
c "C" [class: borrador]
d "D" [dash: [5, 5], line: dotted, radius: 0]
e "E" [class: borrador, line: dotted]
a -> b [color: marca]
b -> c [dash: [8, 4], end: cross]
c -> d [motion: dashes, speed: slow]
d -> e [weight: 3, headSize: 2]`);
    const { data: back, losses } = importDiagram(lines.join('\n'), 'mermaid');
    expect(losses).toEqual([]);
    const look = (v: unknown): unknown[] => {
      const { spec } = readDiagram(v);
      if (spec.type !== 'flow') return [];
      const nodes = spec.nodes.map(({ fill, stroke, weight, line, dash, radius, opacity, textColor, font, fontSize }) => ({ fill, stroke, weight, line: dash ? undefined : line, dash, radius, opacity, textColor, font, fontSize }));
      return [...nodes, ...spec.edges.map(({ kind, color, weight, dash, start, end, motion, speed }) => ({ kind, color, weight, dash, start, end, motion, speed }))];
    };
    expect(look(back)).toEqual(look(data));
  });

  it('flow: its own dash, the corners and the text of the boxes', () => {
    const { lines, losses } = styled(`flow format 2
style .borrador [dash: [8, 4, 2, 4], radius: 14, fontSize: 18, font: serif]
style .punteado [line: dotted]
a "A" [class: borrador]
b "B" [dash: [2, 2], line: dashed, radius: 0, font: hand]
c "C" [class: [borrador, punteado]]`);
    expect(lines).toEqual(
      expect.arrayContaining([
        'classDef borrador stroke-dasharray:8 4 2 4,rx:14px,ry:14px,font-size:18px,font-family:serif',
        'classDef punteado stroke-dasharray:2 4',
        'style b stroke-dasharray:2 2,rx:0px,ry:0px,font-family:cursive',
      ]),
    );
    // The last class wins in both.
    expect(lines.filter((line) => line.startsWith('style c'))).toEqual([]);
    expect(losses).toEqual([]);
  });

  it('flow: its own dash, the ends and the dashes in motion of the connections', () => {
    const { lines, losses } = styled(`flow format 2
style edge [motion: none]
a "A"
b "B"
a -> b [dash: [8, 4], line: dotted, end: cross]
a -> b [start: circle-filled, end: circle-filled, weight: thick]
a -> b : va [motion: dashes, speed: fast]
a -> b [motion: dashes, line: dashed]
a -> b [end: none]
e "Un id de caja"`);
    expect(lines).toEqual(
      expect.arrayContaining(['a --x b', 'a o==o b', 'a e_2@-->|"va"| b', 'a e_3@-.-> b', 'a --- b', 'linkStyle 0 stroke-dasharray:8 4', 'linkStyle 1 stroke-width:3px', 'e_2@{ animation: fast }', 'e_3@{ animate: true }']),
    );
    expect(losses).toEqual([]);
  });

  it('flow: says every property of the look that Mermaid does not keep', () => {
    const { losses } = styled(`flow format 2
packet pedido [color: amber]
motion latido 600ms
  at 0% [scale: 1]
  at 100% [scale: 1.1]
a "A" [fill: teal, fillTo: red, fillAngle: 45, shadow: hard, shadowX: 3, rotate: 10, align: left, valign: top, motion: latido]
b "B"
a -> b [headSize: 2, route: curved, start: circle, end: open, motion: dot, travel: both]
a -> b [carry: pedido, every: 900ms, start: cross, end: arrow]`);
    expect(losses).toEqual([
      expect.stringMatching(/: fillTo, fillAngle, align, valign, shadow, shadowX, motion, rotate, start, end, headSize, route, travel, carry, every\.$/),
      expect.stringMatching(/animaciones propias, paquetes\.$/),
    ]);
  });

  it('architecture: the ends and the dashes in motion need a flowchart too', () => {
    const arch = (edge: string): string[] => styled(`architecture format 2\na "A"\nb "B"\na -> b [${edge}]`).lines;
    for (const edge of ['dash: [8, 4]', 'end: cross', 'motion: dashes']) expect(arch(edge), edge).toContain('flowchart TD');
    for (const edge of ['headSize: 2', 'motion: dot', 'end: open']) expect(arch(edge), edge).toContain('architecture-beta');
  });

  it('class: says the corners, which Mermaid does not draw there', () => {
    const { lines, losses } = styled('class format 2\nclass A "A" [radius: 9, dash: [8, 4]]\nclass B "B" [font: mono]');
    expect(lines).toEqual(expect.arrayContaining(['style A cursor:default,stroke-dasharray:8 4', 'style B cursor:default,font-family:monospace']));
    expect(losses).toEqual([expect.stringMatching(/: radius\./)]);
  });
});

describe('a file without format', () => {
  const doc = (nodes: JsonObject[], edges: JsonObject[] = []): JsonObject => ({ type: 'flow', nodes, edges });
  const both = (data: JsonObject): { before: ReturnType<typeof exportMermaid>; now: ReturnType<typeof exportMermaid> } => {
    const { spec } = readDiagram(data);
    return { before: exportMermaid(spec), now: exportMermaid(spec, data) };
  };

  it('writes the same as before when no box has its own colours', () => {
    const { before, now } = both(doc([{ id: 'a', shadow: 'soft', font: 'mono' }, { id: 'b' }], [{ from: 'a', to: 'b', color: 'red', route: 'curved', motion: 'dot' }]));
    expect(now.text).toBe(before.text);
    expect(now.losses).toHaveLength(before.losses.length);
  });

  it('passes fill, stroke and the text colour of a box as style', () => {
    const { before, now } = both(doc([{ id: 'a', fill: '#FFFFFF', stroke: '#111111', textColor: 'red' }]));
    expect(before.losses).toHaveLength(2);
    expect(now).toEqual({ text: `${before.text}  style a fill:#ffffff,stroke:#111111,color:#b23a48\n`, losses: [] });
  });

  it('says the text style that does not pass, without the colour that does', () => {
    const { now } = both(doc([{ id: 'a', textColor: 'red', font: 'mono' }]));
    expect(now.losses).toEqual([expect.not.stringContaining('textColor')]);
  });

  it('writes the ends of a connection that Mermaid has, and says the others', () => {
    const { before, now } = both(doc([{ id: 'a' }, { id: 'b' }], [{ from: 'a', to: 'b', end: 'cross' }, { from: 'a', to: 'b', start: 'diamond' }, { from: 'a', to: 'b' }]));
    expect(now).toEqual(before);
    expect(now.text).toContain('a --x b\n  a --> b\n  a --> b\n');
    expect(now.losses).toEqual([expect.stringContaining('"start"')]);
  });

  it('says the animation, which is lost with its steps', () => {
    const { now } = both({ ...doc([{ id: 'a' }]), animate: { preset: 'pulse' } });
    expect(now.losses).toEqual([expect.stringContaining('animación')]);
  });

  it('keeps architecture-beta for a style that is only in the connections', () => {
    const data: JsonObject = { type: 'architecture', nodes: [{ id: 'a', title: 'A' }], edges: [{ from: 'a', to: 'a', color: 'red' }] };
    expect(convertTo(data, 'mermaid')).toEqual(exportMermaid(readDiagram(data).spec));
  });
});

describe('a document of format 4 in Mermaid', () => {
  it('has the look of its templates, of the bases of its styles and of its packages', () => {
    const doc: JsonObject = {
      type: 'flow',
      format: 4,
      values: { v: '2' },
      packages: { 'acme/brand': { version: 1, order: 1, styles: { '.critical': { order: 1, stroke: '#c33c00' } } } },
      styles: { '.base': { order: 1, weight: 3 }, '.own': { order: 2, class: 'base', fill: '#ffeedd' } },
      templates: { service: { class: 'own', textColor: '#112233' } },
      nodes: [{ id: 'a', label: 'A {{v}}', as: 'service' }, { id: 'b', label: 'B', class: 'brand.critical' }],
      edges: [{ from: 'a', to: 'b' }],
    };
    const { text, losses } = convertTo(doc, 'mermaid', (work) => work(doc));
    expect(text).toContain('A 2');
    expect(text).toMatch(/class a own/);
    expect(text).toMatch(/classDef own .*fill:#ffeedd/);
    expect(text).toMatch(/classDef own .*stroke-width:3px/);
    expect(text).toMatch(/style a color:#112233/);
    expect(text).toMatch(/classDef \S+ stroke:#c33c00/);
    expect(losses).toEqual([]);
  });
});

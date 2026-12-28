import { describe, expect, it } from 'vitest';
import { toOak } from 'oak-format/engine/dsl/index.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { checkDiagram, readDiagram } from 'oak-format/engine/read-diagram.js';
import { importDiagram } from '../index.js';

function load(text: string): { data: JsonObject; losses: string[] } {
  const { data, losses } = importDiagram(text, 'mermaid');
  if (!isObject(data)) throw new Error('not an object');
  checkDiagram(data);
  return { data, losses };
}

const boxes = (data: JsonObject, key: string): JsonObject[] => (Array.isArray(data[key]) ? data[key].filter(isObject) : []);
const box = (data: JsonObject, key: string, id: string): JsonObject | undefined => boxes(data, key).find((n) => n.id === id);

describe('styles from a Mermaid flowchart', () => {
  it('turns classDef, class, :::, style and linkStyle into styles, classes and own fields', () => {
    const { data, losses } = load(`flowchart LR
      x:::a --> y & z
      classDef a fill:#f9f,stroke:#333,stroke-width:4px,color:white,stroke-dasharray:5 5
      classDef default fill:#eee
      class y,z a
      style x fill:#abcdef,opacity:0.5
      linkStyle 0 stroke:red,stroke-width:2.5px
      linkStyle default stroke:#333`);
    expect(data.format).toBe(2);
    expect(data.styles).toEqual({
      node: { order: 1, fill: '#eeeeee' },
      edge: { order: 2, color: '#333333' },
      '.a': { order: 3, fill: '#ff99ff', stroke: '#333333', weight: 4, textColor: '#ffffff', dash: [5, 5] },
    });
    expect(box(data, 'nodes', 'x')).toMatchObject({ class: 'a', fill: '#abcdef', opacity: 0.5 });
    expect(box(data, 'nodes', 'y')).toMatchObject({ class: 'a' });
    expect(boxes(data, 'edges')).toEqual([
      { from: 'x', to: 'y', color: '#ff0000', weight: 2.5 },
      { from: 'x', to: 'z' },
    ]);
    expect(losses).toEqual([]);
    expect(readDiagram(data).spec).toMatchObject({ nodes: [{ fill: '#abcdef', stroke: '#333333' }, { fill: '#ff99ff' }, { fill: '#ff99ff' }] });
    expect(toOak(data)).toContain('style .a [');
  });

  it('adapts the names, and numbers those that end the same', () => {
    const { data, losses } = load(`flowchart LR
      a:::Mi_Clase --> b:::mi-clase --> c:::1st --> d:::Énfasis
      classDef Mi_Clase fill:#111
      classDef mi-clase fill:#222
      classDef 1st fill:#333
      classDef Énfasis fill:#444
      class d Énfasis
      class b,c Mi_Clase`);
    expect(Object.keys(isObject(data.styles) ? data.styles : {})).toEqual(['.mi-clase', '.mi-clase-2', '.c-1st', '.enfasis']);
    expect(boxes(data, 'nodes').map((n) => n.class)).toEqual(['mi-clase', ['mi-clase-2', 'mi-clase'], ['c-1st', 'mi-clase'], 'enfasis']);
    expect(losses).toEqual([]);
  });

  it('keeps every name inside the 40 letters of a style', () => {
    const long = 'x'.repeat(50);
    const { data } = load(`flowchart LR\n a --> b\n classDef ${long}1 fill:#111\n classDef ${long}2 fill:#222\n class a ${long}1\n class b ${long}2`);
    const names = Object.keys(isObject(data.styles) ? data.styles : {});
    expect(new Set(names).size).toBe(2);
    for (const name of names) expect(name.length).toBeLessThanOrEqual(41);
  });

  it('reads the colours that CSS has a name or a short form for', () => {
    const { data } = load('flowchart LR\n a --> b\n style a fill:rebeccapurple,stroke:rgb(255, 0, 10),color:TEAL');
    expect(box(data, 'nodes', 'a')).toMatchObject({ fill: '#663399', stroke: '#ff000a', textColor: '#008080' });
  });

  it('says once what Oak does not have, and drops a class that keeps nothing', () => {
    const { data, losses } = load(`flowchart LR
      a:::round --> b
      classDef round filter:none,font-weight:bold
      style a fill:transparent,stroke:#333,filter:none,stroke-width:40px
      linkStyle 0 fill:none,color:red,stroke:#333`);
    expect(losses).toEqual([expect.stringMatching(/filter, font-weight, fill:transparent, stroke-width:40px, color/)]);
    expect(data.styles).toBeUndefined();
    expect(box(data, 'nodes', 'a')).toEqual({ id: 'a', kind: 'action', label: 'a', stroke: '#333333' });
    expect(boxes(data, 'edges')[0]).toMatchObject({ color: '#333333' });
  });

  it('reads a dash as the line that Oak writes with it, or as its own numbers', () => {
    const dashOf = (css: string): JsonObject => {
      const { id: _, kind: _kind, label: _label, ...look } = box(load(`flowchart LR\n a --> b\n style a ${css}`).data, 'nodes', 'a') ?? {};
      return look;
    };
    expect(dashOf('stroke-dasharray:6 4')).toEqual({ line: 'dashed' });
    expect(dashOf('stroke-dasharray:2 4')).toEqual({ line: 'dotted' });
    expect(dashOf('stroke-dasharray:0')).toEqual({ line: 'solid' });
    expect(dashOf('stroke-dasharray:none')).toEqual({ line: 'solid' });
    expect(dashOf('stroke-dasharray:5')).toEqual({ dash: [5, 5] });
    expect(dashOf('stroke-dasharray:8px 4px 2px')).toEqual({ dash: [8, 4, 2] });
    expect(dashOf('stroke-dasharray:0 6')).toEqual({ line: 'dotted' });
    expect(dashOf('stroke-dasharray:90 6')).toEqual({ line: 'dashed' });
  });

  it('reads the corners and the family of the text', () => {
    const { data, losses } = load(`flowchart LR
      a:::x --> b:::y --> c
      classDef x rx:8px,ry:8px,font-family:"Courier New"\\,monospace
      classDef y rx:8,font-family:Arial\\,sans-serif,font-size:20px
      style c font-family:Georgia,rx:0,font-family:papyrus`);
    expect(data.styles).toEqual({ '.x': { order: 1, radius: 8, font: 'mono' }, '.y': { order: 2, radius: 8, font: 'sans', fontSize: 20 } });
    expect(box(data, 'nodes', 'c')).toMatchObject({ radius: 0, font: 'serif' });
    expect(losses).toEqual([expect.stringMatching(/: font-family:papyrus\./)]);
  });

  it('keeps the dashes and the lines as they are: in both the last style wins', () => {
    const over = load(`flowchart LR
      a:::x --> b
      class a y
      classDef x stroke-dasharray:8 2
      classDef y stroke-dasharray:6 4`);
    expect(over.data.styles).toEqual({ '.x': { order: 1, dash: [8, 2] }, '.y': { order: 2, line: 'dashed' } });
    const solid = load(`flowchart LR
      a:::x --> b
      a -.-> b
      classDef x stroke-dasharray:8 2
      style a stroke-dasharray:0
      linkStyle default stroke-dasharray:3 3
      linkStyle 0 stroke-dasharray:none`);
    expect(solid.data.styles).toEqual({ edge: { order: 1, dash: [3, 3] }, '.x': { order: 2, dash: [8, 2] } });
    expect(box(solid.data, 'nodes', 'a')).toMatchObject({ line: 'solid' });
    expect(boxes(solid.data, 'edges')[0]).toMatchObject({ line: 'solid' });
    expect(boxes(solid.data, 'edges')[1]).not.toHaveProperty('line');
  });

  it('reads the wide arrows and the ends of a link, under its linkStyle', () => {
    const { data, losses } = load(`flowchart LR
      a ==> b
      a --x b
      a o--o b
      a x-.-x b
      a ==o b
      b x-- a
      linkStyle 4 stroke-width:6px`);
    expect(boxes(data, 'edges')).toEqual([
      { from: 'a', to: 'b', weight: 'thick' },
      { from: 'a', to: 'b', end: 'cross' },
      { from: 'a', to: 'b', kind: 'both', start: 'circle-filled', end: 'circle-filled' },
      { from: 'a', to: 'b', kind: 'both', line: 'dashed', start: 'cross', end: 'cross' },
      { from: 'a', to: 'b', weight: 6, end: 'circle-filled' },
      { from: 'a', to: 'b', end: 'cross' },
    ]);
    expect(losses).toEqual([]);
    const all = load('flowchart LR\n a ==> b\n linkStyle default stroke-width:1px');
    expect(boxes(all.data, 'edges')).toEqual([{ from: 'a', to: 'b' }]);
  });

  it('reads the movement of a link by its name', () => {
    const { data, losses } = load(`flowchart LR
      a e1@--> b
      b e2@--> c & d
      c e3@--> d
      e1@{ animate: true }
      e2@{ animation: slow }
      e3@{ animate: false }`);
    expect(boxes(data, 'edges')).toEqual([
      { from: 'a', to: 'b', motion: 'dashes' },
      { from: 'b', to: 'c', motion: 'dashes', speed: 'slow' },
      { from: 'b', to: 'd', motion: 'dashes', speed: 'slow' },
      { from: 'c', to: 'd' },
    ]);
    expect(losses).toEqual([]);
    expect(load('flowchart LR\n a e1@--> b\n e1@{ curve: linear }').losses).toEqual([expect.stringContaining('id@{')]);
    expect(load('flowchart LR\n a e1@--> b').losses).toEqual([expect.stringContaining('e1@')]);
  });

  it('says which classes have no definition and which targets are not a box', () => {
    const { data, losses } = load(`flowchart LR
      subgraph zona
        a:::nadie --> b
      end
      style zona fill:#eee
      linkStyle 7 stroke:#333`);
    expect(losses).toEqual([expect.stringContaining('nadie'), expect.stringMatching(/zona.*linkStyle 7/)]);
    expect(box(data, 'nodes', 'a')?.class).toBeUndefined();
  });

  it('counts the invisible links, as Mermaid does', () => {
    const { data } = load('flowchart LR\n a ~~~ b\n b --> c\n linkStyle 1 stroke:#333');
    expect(boxes(data, 'edges')).toEqual([{ from: 'b', to: 'c', color: '#333333' }]);
  });

  it('reads several statements on one line and a repeated classDef', () => {
    const { data } = load('flowchart LR\n a:::x --> b\n classDef x fill:#f00; classDef x stroke:#0f0;');
    expect(data.styles).toEqual({ '.x': { order: 1, fill: '#ff0000', stroke: '#00ff00' } });
  });

  it('gives no format to a diagram without styles, or with only what old files have', () => {
    expect(load('flowchart LR\n a --> b').data.format).toBeUndefined();
    expect(JSON.stringify(load('flowchart LR\n a -.->|x| b').data.edges)).toBe('[{"from":"a","to":"b","kind":"ret","label":"x"}]');
    expect(load('flowchart LR\n a --> b\n style a fill:#f9f').data).not.toHaveProperty('format');
  });

  it('takes any name as an ordinary one, and keeps the first 98 classes', () => {
    const { data } = load('flowchart LR\n a:::constructor --> b:::__proto__\n classDef constructor fill:#111\n classDef __proto__ fill:#222');
    expect(boxes(data, 'nodes').map((n) => n.class)).toEqual(['constructor', 'proto']);
    const many = Array.from({ length: 120 }, (_, i) => ` classDef c${i} fill:#111`).join('\n');
    const { data: full, losses } = load(`flowchart LR\n a:::c0 --> b\n${many}`);
    expect(Object.keys(isObject(full.styles) ? full.styles : {})).toHaveLength(98);
    expect(losses).toEqual([expect.stringContaining('100')]);
  });
});

describe('styles from the other Mermaid diagrams', () => {
  it('er', () => {
    const { data, losses } = load(`erDiagram
      CLIENTE:::caro {
        int id PK "a:::b"
      }
      CLIENTE:::caro,vip ||--o{ "Pedido web":::vip : "hace:::algo"
      SUELTA["Una tabla"]:::vip
      classDef default stroke:#333
      classDef caro fill:#fee,stroke-width:3px
      classDef vip font-size:18px
      class SUELTA caro
      style CLIENTE color:#c00`);
    expect(data).toMatchObject({ format: 2, styles: { node: { order: 1, stroke: '#333333' }, '.caro': { order: 2, fill: '#ffeeee', weight: 3 }, '.vip': { order: 3, fontSize: 18 } } });
    expect(boxes(data, 'entities')).toEqual([
      { id: 'CLIENTE', class: ['caro', 'vip'], textColor: '#cc0000', columns: [{ name: 'id', type: 'int', key: 'pk', note: 'a:::b' }] },
      { id: 'Pedido_web', label: 'Pedido web', class: 'vip' },
      { id: 'SUELTA', label: 'Una tabla', class: ['vip', 'caro'] },
    ]);
    expect(boxes(data, 'relations')[0]).toMatchObject({ from: 'CLIENTE', to: 'Pedido_web', label: 'hace:::algo' });
    expect(losses).toEqual([]);
  });

  it('state', () => {
    const { data, losses } = load(`stateDiagram-v2
      [*] --> Quieto
      Quieto --> Roto:::mal : falla
      Solo:::mal
      state Grupo {
        Dentro --> Fuera
      }
      classDef mal fill:#f00,color:white
      class Quieto, Dentro mal
      style Fuera stroke:#333,stroke-width:3px`);
    expect(data).toMatchObject({ format: 2, styles: { '.mal': { order: 1, fill: '#ff0000', textColor: '#ffffff' } } });
    expect(boxes(data, 'states').map((s) => [s.id, s.class])).toEqual([['start', undefined], ['Quieto', 'mal'], ['Roto', 'mal'], ['Solo', 'mal'], ['Grupo', undefined]]);
    expect(boxes(data, 'transitions')[1]).toEqual({ from: 'Quieto', to: 'Roto', label: 'falla' });
    const group = box(data, 'states', 'Grupo');
    expect(group && boxes(group, 'states')).toEqual([{ id: 'Dentro', class: 'mal' }, { id: 'Fuera', stroke: '#333333', weight: 3 }]);
    expect(losses).toEqual([]);
  });

  it('class', () => {
    const { data, losses } = load(`classDiagram
      class Pato:::ave {
        +nada()
      }
      Pato --> Lago
      Lago:::agua
      cssClass "Lago, Pato" fijo
      classDef ave fill:#ff0
      classDef agua fill:#0ff;
      classDef fijo stroke:#333
      style Lago stroke-width:5px`);
    expect(boxes(data, 'classes')).toEqual([
      { id: 'Pato', methods: ['+nada()'], class: ['ave', 'fijo'] },
      { id: 'Lago', class: ['agua', 'fijo'], weight: 5 },
    ]);
    expect(data).toMatchObject({ format: 2, styles: { '.ave': { order: 1 }, '.agua': { order: 2, fill: '#00ffff' }, '.fijo': { order: 3 } } });
    expect(losses).toEqual([]);
  });

  it('architecture', () => {
    const { data, losses } = load(`architecture-beta
      group g(cloud)[G]
      service a(server)[A] in g
      service b(database)[B]
      a:R --> L:b
      classDef caro fill:#fee
      class a caro
      style b stroke:#333`);
    expect(data).toMatchObject({ format: 2, styles: { '.caro': { order: 1, fill: '#ffeeee' } }, nodes: [{ id: 'b', stroke: '#333333' }], zones: [{ nodes: [{ id: 'a', class: 'caro' }] }] });
    expect(losses.join()).not.toContain('classDef');
  });
});

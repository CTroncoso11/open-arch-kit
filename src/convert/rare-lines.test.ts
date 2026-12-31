import { describe, expect, it } from 'vitest';
import { convertTexts } from '../i18n/convert.js';
import { DiagramSpecSchema, type DiagramSpec } from 'oak-format/engine/types.js';
import { importDiagram, type ImportFormat } from './index.js';
import { exportMermaid } from './to-mermaid/index.js';

type Of<K extends DiagramSpec['type']> = Extract<DiagramSpec, { type: K }>;

/** Lines that few files have: each one is either kept in the drawing or named in the notes, never dropped in silence. */
function read<K extends DiagramSpec['type']>(format: ImportFormat, type: K, text: string): { spec: Of<K>; losses: string[] } {
  const { data, losses } = importDiagram(text, format);
  const spec = DiagramSpecSchema.parse(data);
  expect(spec.type).toBe(type);
  return { spec: spec as Of<K>, losses };
}

describe('rare lines of D2', () => {
  it('names the root settings it cannot keep', () => {
    const { losses } = read('d2', 'architecture', 'style.fill: "#eee"\nmargin: 3 {shape: circle}\ngrid-rows: 2\nshape: circle\nhorno -> vitrina');
    expect(losses).toEqual(expect.arrayContaining([convertTexts().d2.styles, convertTexts().d2.diagramProperty('grid-rows'), convertTexts().d2.diagramProperty('shape')]));
  });

  it('names the shapes, icons and fixed places it cannot keep', () => {
    const { spec, losses } = read(
      'd2',
      'architecture',
      'horno: Horno {shape: parallelogram}\nvitrina: {icon: https://iconos.test/zzqx.svg}\naviso: Abierto {near: top-center}\nhorno -> vitrina',
    );
    expect(spec.nodes.map((n) => n.id)).toEqual(['horno', 'vitrina', 'aviso']);
    expect(losses).toEqual(
      expect.arrayContaining([convertTexts().d2.shapeAsBox('parallelogram'), convertTexts().d2.unknownIcon('https://iconos.test/zzqx.svg'), convertTexts().d2.near]),
    );
  });
});

describe('rare lines of Structurizr', () => {
  it('skips properties and keeps the views it knows', () => {
    const { spec, losses } = read(
      'structurizr',
      'architecture',
      'workspace {\n model {\n  properties {\n   "a" "b"\n  }\n  perspectives {\n  }\n  tienda = softwareSystem "Tienda" {\n   url "https://tienda.test"\n   properties {\n    "a" "b"\n   }\n   caja = container "Caja"\n  }\n }\n views {\n  systemContext tienda\n  !script algo\n }\n}',
    );
    expect(spec.zones.map((z) => [z.id, z.nodes.map((n) => n.id)])).toEqual([['tienda', ['caja']]]);
    expect(losses).toHaveLength(5);
    expect(losses).toEqual(expect.arrayContaining([convertTexts().structurizr.views('systemContext'), convertTexts().structurizr.detailLevel]));
    for (const word of ['properties', 'perspectives', 'url']) expect(losses.filter((loss) => loss.includes(`"${word}"`)), word).toHaveLength(1);
  });
});

describe('rare lines of Mermaid', () => {
  it('architecture: title, link text, a service nobody declared and a line it cannot read', () => {
    const { spec, losses } = read(
      'mermaid',
      'architecture',
      'architecture-beta\n  title Panadería\n  group local(cloud)[Local]\n  group fondo[Fondo] in local\n  service horno(server)[Horno] in local\n  service caja[Caja]\n  horno:R -[pan]- L:caja\n  caja:R --> L:banco\n  ???',
    );
    expect(spec.title).toBe('Panadería');
    expect(spec.nodes.map((n) => n.id)).toEqual(['caja', 'banco']);
    expect(spec.zones.map((z) => [z.id, z.nodes.map((n) => n.id), z.zones.map((inner) => inner.id)])).toEqual([['local', ['horno'], ['fondo']]]);
    expect(spec.edges.map((e) => [e.from, e.to, e.kind, e.label])).toEqual([['horno', 'caja', 'plain', 'pan'], ['caja', 'banco', 'flow', undefined]]);
    expect(losses).toEqual(
      expect.arrayContaining([convertTexts().architecture.groupIcons, convertTexts().architecture.createdService('banco'), convertTexts().common.skippedLine('???')]),
    );
  });

  it('class: notes and links are named', () => {
    const { spec, losses } = read('mermaid', 'class', 'classDiagram\n  Pan : +peso int\n  note for Pan "Del día"\n  click Pan href "https://pan.test"\n  ???');
    expect(spec.classes.map((c) => c.id)).toEqual(['Pan']);
    expect(losses).toEqual([convertTexts().classDiagram.notes, convertTexts().classDiagram.interactions, convertTexts().common.skippedLine('???')]);
  });

  it('er: a column it cannot read is named and the others stay', () => {
    const { spec, losses } = read('mermaid', 'er', 'erDiagram\n  PAN {\n    int id PK\n    ???\n    string masa\n  }');
    expect(spec.entities[0]?.columns.map((c) => c.name)).toEqual(['id', 'masa']);
    expect(losses).toEqual([convertTexts().er.unknownAttribute('???')]);
  });

  it('flowchart: an arrow without an end keeps its first node', () => {
    const { spec, losses } = read('mermaid', 'flow', 'flowchart LR\n  masa --> horno\n  horno -->');
    expect(spec.nodes.map((n) => n.id)).toEqual(['masa', 'horno']);
    expect(spec.edges).toHaveLength(1);
    expect(losses.length).toBeLessThanOrEqual(1);
  });

  it('sequence: deactivate after its own message, and a message without text', () => {
    const { spec } = read('mermaid', 'sequence', 'sequenceDiagram\n  Caja->>+Horno: pide\n  Horno-->>Caja:\n  deactivate Horno');
    expect(spec.steps).toEqual([
      expect.objectContaining({ from: 'Caja', to: 'Horno', activate: true, label: 'pide' }),
      expect.objectContaining({ from: 'Horno', to: 'Caja', deactivate: true }),
    ]);
    expect(spec.steps[1]).not.toHaveProperty('label');
  });

  it('state: a named block, a state alone and one with its text', () => {
    const { spec } = read('mermaid', 'state', 'stateDiagram-v2\n  state "En el horno" as horno {\n    subir --> dorar\n  }\n  state frio\n  state listo : A la venta\n  horno --> listo');
    expect(spec.states.map((s) => [s.id, s.label, s.states.map((inner) => inner.id)])).toEqual([
      ['horno', 'En el horno', ['subir', 'dorar']],
      ['frio', undefined, []],
      ['listo', 'A la venta', []],
    ]);
  });

  it('gitgraph: another main branch goes to Mermaid and comes back', () => {
    const { spec } = read('mermaid', 'gitgraph', "%%{init: { 'gitGraph': { 'mainBranchName': 'tronco' } } }%%\ngitGraph\n  commit\n  branch pan\n  commit\n  checkout tronco\n  merge pan");
    expect(spec.mainBranch).toBe('tronco');
    expect(read('mermaid', 'gitgraph', exportMermaid(spec).text).spec).toEqual(spec);
  });

  it('state: the label of a group that Mermaid cannot write is named', () => {
    const { spec } = read('mermaid', 'state', 'stateDiagram-v2\n  state "En el horno" as horno {\n    subir --> dorar\n  }');
    expect(spec.states[0]?.label).toBe('En el horno');
    expect(exportMermaid(spec).losses).toEqual([convertTexts().toState.compositeLabels]);
  });
});

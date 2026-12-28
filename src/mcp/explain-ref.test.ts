import { describe, expect, it } from 'vitest';
import { toJson, type JsonObject } from '../canvas-ops.js';
import { loadDoc } from '../doc-text.js';
import { explainRef } from './explain-ref.js';

const SHOP = `architecture right format 2
title "Compra"

color marca "#c33c00"
color suelto "#112233"

style node [shadow: soft]
style .pago [color: marca, weight: 3.5]

motion latido 600ms
  at 0% [scale: 1]
  at 100% [scale: 1.1]

packet pedido "Pedido" [color: marca]

app "App" [motion: latido]
api "API"

app -> api : Paga [class: pago]

animate walkthrough
  step api : "Uno"
  step app : "Dos"
`;
const lineIn = (text: string, start: string): number => text.split('\n').findIndex((line) => line.trimStart().startsWith(start)) + 1;
const line = (start: string): string => ` · línea ${lineIn(SHOP, start)}`;

function explain(text: string, ref: string, page?: string): Promise<string> {
  const doc = loadDoc(text, 'compra.oak');
  return explainRef({ doc, data: toJson(doc.data) }, page, ref);
}

describe('explain_element of what a file defines', () => {
  it('gives the text of a definition, where it is and what uses it', async () => {
    const color = await explain(SHOP, 'color marca');
    expect(color).toContain('color marca "#c33c00"');
    expect(color).toContain(`Definido en: colors.marca${line('color marca')}`);
    expect(color).toContain('Lo usan (2):');
    expect(color).toContain('packets.pedido.color');
    const motion = await explain(SHOP, 'motion latido');
    expect(motion).toContain('motion latido 600ms\n  at 0% [scale: 1]');
    expect(motion).toContain(`- app · nodes.0.motion${line('app "App"')}`);
    expect(await explain(SHOP, 'packet pedido')).toContain('packet pedido "Pedido" [color: marca]');
  });

  it('says when nobody uses it', async () => {
    expect(await explain(SHOP, 'color suelto')).toMatch(/Nadie lo usa\.$/);
  });

  it('takes a class with and without its dot, and says its order', async () => {
    const dotted = await explain(SHOP, 'style .pago');
    expect(dotted).toContain('style .pago [');
    expect(dotted).toContain('Orden: 2 (gana el mayor)');
    expect(await explain(SHOP, 'style pago')).toBe(dotted);
  });

  it('names what there is when the name is wrong', async () => {
    await expect(explain(SHOP, 'motion latdo')).rejects.toThrow(/No existe motion "latdo"\..*latido/);
    await expect(explain('flow right\na "A"\n', 'packet nada')).rejects.toThrow('El archivo no define ninguno.');
  });

  it('puts first an element with that same id', async () => {
    const doc = loadDoc(JSON.stringify({ type: 'flow', nodes: [{ id: 'animate', label: 'Animador' }], edges: [] }), 'a.json');
    expect(await explainRef({ doc, data: toJson(doc.data) }, undefined, 'animate')).toContain('Animador');
  });

  it('keeps apart what all the pages share and what one page has', async () => {
    const page = (id: string, color: string): JsonObject => ({
      id,
      name: id,
      diagram: { type: 'flow', colors: { propio: '#112233' }, nodes: [{ id: 'a', label: 'A', fill: color }], edges: [] },
    });
    const doc = loadDoc(JSON.stringify({ type: 'pages', format: 2, colors: { marca: '#c33c00' }, pages: [page('p1', 'marca'), page('p2', 'propio')] }, null, 2), 'libro.json');
    const at = (ref: string, id: string): Promise<string> => explainRef({ doc, data: toJson(doc.data) }, id, ref);
    const shared = await at('color marca', 'p2');
    expect(shared).toContain('común a todas las páginas');
    expect(shared).toContain('pages.0.diagram.nodes.0.fill');
    const own = await at('color propio', 'p2');
    expect(own).toContain('Definido en: pages.1.diagram.colors.propio');
    expect(own).toContain('de esta página');
    expect(own).toContain('Lo usan (1):');
  });
});

const FOUR = `architecture right format 4
title "Tienda {{version}}"

package acme/brand 2 [title: "Acme", license: "MIT"]
  color brand "#c33c00"
  style .critical [stroke: brand]
  template box [icon: db]

value version "2.1"
template servicio [tech: nestjs, class: critical]
transition caida 500ms
  at 0% [y: -60]
  at 100% [y: 0]
effect alerta target
  set target [stroke: red]

api "API {{version}}" [as: servicio]
db "Base" [as: brand.box]

animate scene
  step : "Falla"
    show api [with: caida]
      run alerta on api
`;

describe('explain_element of what came with format 4', () => {
  it.each([
    ['value version', 'value version "2.1"', ['title', 'nodes.0.title']],
    ['template servicio', 'template servicio [', ['nodes.0.as']],
    ['transition caida', 'transition caida 500ms', ['animate.steps.0.actions.0.with']],
    ['effect alerta', 'effect alerta target\n  set target [stroke: red]', ['animate.steps.0.actions.0.then.0.effect']],
  ])('tells %s, where it is and what uses it', async (ref, written, places) => {
    const told = await explain(FOUR, ref);
    expect(told).toContain(written);
    expect(told).toContain(`Lo usan (${places.length}):`);
    for (const place of places) expect(told).toContain(place);
    expect(told).toMatch(/Definido en: \w+\.\w+ · línea \d+/);
  });

  it('tells what a package holds and who needs it', async () => {
    const told = await explain(FOUR, 'package acme/brand');
    expect(told).toContain('package acme/brand 2 · "Acme" · MIT');
    expect(told).toContain('templates: box');
    expect(told).toContain('nodes.1.as');
    expect(told).toContain('templates.servicio.class');
  });

  it('finds what a package gives, by its own name and with that of the package', async () => {
    for (const ref of ['style critical', 'style .critical']) {
      const told = await explain(FOUR, ref);
      expect(told).toContain('style .critical [stroke: brand]');
      expect(told).toContain('Definido en: packages');
    }
    expect(await explain(FOUR, 'template brand.box')).toContain('nodes.1.as');
    await expect(explain(FOUR, 'template nada')).rejects.toThrow(/No existe template "nada".*servicio/);
  });

  it('says of a box which template and which package give its look, and what the steps run on it', async () => {
    const told = await explain(FOUR.replace('class: critical]', 'class: critical, fill: "#ffffff"]'), 'api');
    expect(told).toContain('fill: #ffffff (de la plantilla servicio)');
    expect(told).toMatch(/stroke: #c33c00 \(de \.critical del paquete acme\/brand\)/);
    expect(told).toContain('run alerta on api');
  });
});

describe('explain_element of the animation', () => {
  it('gives the steps of an animation without actions', async () => {
    const told = await explain(SHOP, 'animate');
    expect(told).toMatch(/^Animación walkthrough · 2 pasos · \d+ ms por vuelta, se repite/);
    expect(told).toMatch(/Paso 0 "Uno" · api · 0 a \d+ ms · línea \d+/);
  });

  it('says how to begin when there is none', async () => {
    expect(await explain('flow right\na "A"\nb "B"\na -> b\n', 'animate')).toMatch(/no tiene animación.*animation_edit/);
  });
});

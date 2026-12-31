import { describe, expect, it } from 'vitest';
import { getAt, pagesOf, type JsonObject } from '../model/index.js';
import { wrongIn } from 'oak-format/engine/read-diagram.js';
import { runCommand } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-18T10:00:00.000Z', author: { name: 'Agente', agent: true }, refusal: wrongIn };

const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'a' }], edges: [] };
const PAGES: JsonObject = {
  type: 'pages',
  pages: [
    { id: 'p1', name: 'Uno', diagram: FLOW },
    { id: 'p2', name: 'Dos', diagram: { file: 'x.oak' } },
  ],
};

const run = (doc: JsonObject, name: string, args: unknown, page?: string): CommandResult => runCommand(doc, { name, args, ...(page === undefined ? {} : { page }) }, CTX);

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

const ids = (doc: JsonObject): string[] => pagesOf(doc).map((p) => p.id);

describe('page commands', () => {
  it('a diagram of format 3 gives its format to the file', () => {
    const doc = changed(run(PAGES, 'page_add', { name: 'Tres', diagram: { ...FLOW, format: 3 } }));
    expect(doc.format).toBe(3);
    expect(getAt(doc, 'pages.2.diagram')).toEqual(FLOW);
  });

  it('refuses a page whose diagram the schema does not read', () => {
    const r = run(PAGES, 'page_add', { name: '', diagram: {} });
    expect(r.refused).toMatch(/^page_add: /);
    expect(r.doc).toBeUndefined();
  });

  it('adds, renames, moves and deletes pages of the whole file', () => {
    const added = run(PAGES, 'page_add', { name: 'Tres', diagram: FLOW });
    expect(added.touched).toEqual(['tres']);
    let doc = changed(added);
    expect(ids(doc)).toEqual(['p1', 'p2', 'tres']);
    doc = changed(run(doc, 'page_rename', { id: 'tres', name: ' Detalle ' }));
    expect(pagesOf(doc)[2]?.name).toBe('Detalle');
    doc = changed(run(doc, 'page_move', { id: 'tres', to: 0 }));
    expect(ids(doc)).toEqual(['tres', 'p1', 'p2']);
    doc = changed(run(doc, 'page_delete', { id: 'p1' }));
    expect(ids(doc)).toEqual(['tres', 'p2']);
  });

  it('any document takes a second page: what it had is the first one', () => {
    const styled: JsonObject = { ...FLOW, title: 'Orders', format: 2, styles: { node: { fill: '#ffffff' } } };
    const doc = changed(run(styled, 'page_add', { name: 'Two', diagram: { ...FLOW, format: 3 } }));
    const { format: _format, ...diagram } = styled;
    expect(doc).toEqual({ type: 'pages', title: 'Orders', format: 3, pages: [{ id: 'page-1', name: 'Página 1', diagram }, { id: 'two', name: 'Two', diagram: FLOW }] });
  });

  it('renames the only page, and an edit that changes nothing leaves the document as it was', () => {
    expect(pagesOf(changed(run(FLOW, 'page_rename', { id: 'page-1', name: 'Main' })))[0]?.name).toBe('Main');
    expect(run(FLOW, 'page_rename', { id: 'page-1', name: 'Página 1' }).doc).toBeUndefined();
    expect(run(FLOW, 'page_move', { id: 'page-1', to: 0 }).doc).toBeUndefined();
  });

  it('refuses unknown pages and deleting the last page', () => {
    expect(run(PAGES, 'page_rename', { id: 'zz', name: 'x' }).refused).toBe('No existe la página "zz" (p1, p2).');
    const one: JsonObject = { type: 'pages', pages: [{ id: 'p1', name: 'Uno', diagram: FLOW }] };
    for (const [doc, id] of [[one, 'p1'], [FLOW, 'page-1']] as const) expect(run(doc, 'page_delete', { id }).refused).toBe('Un documento necesita al menos una página.');
    expect(run(FLOW, 'page_rename', { id: 'zz', name: 'x' }).refused).toBe('No existe la página "zz" (page-1).');
    expect(run(PAGES, 'page_move', { id: 'p1', to: 0 }).doc).toBeUndefined();
  });

  it('diagram commands edit the page they name and refuse pages kept in another file', () => {
    expect(changed(run(PAGES, 'style', { ids: ['a'], status: 'prop' }, 'p1'))).toMatchObject({ pages: [{ diagram: { nodes: [{ id: 'a', status: 'prop' }] } }, {}] });
    expect(run(PAGES, 'style', { ids: ['a'], status: 'prop' }, 'p2').refused).toMatch(/otro archivo \(x\.oak\)/);
    expect(run(PAGES, 'style', { ids: ['a'], status: 'prop' }, 'zz').refused).toBe('No existe la página "zz" (p1, p2).');
  });
});

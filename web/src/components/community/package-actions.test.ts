// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { ReadPack } from 'oak-format/engine/model/four/pack.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { json, setupDom, stubFetch } from '../../test/setup-dom';
import { applyPackageToOpen, applyPendingPackageUse, queuePackageUse, resetPendingPackageUses, restorePackageTry, startPackageTry, useTry } from './package-actions';


setupDom();

const PACK: ReadPack = { name: 'oak/brand', copy: { version: 2, order: 1, title: 'Brand', styles: { '.brand': { order: 1, fill: '#c33c00' } } } };
const EMPTY: JsonObject = { type: 'flow', format: 4, nodes: [{ id: 'a', label: 'A' }], edges: [] };
const textOf = (doc: JsonObject): string => JSON.stringify(doc);

beforeEach(() => {
  resetPendingPackageUses();
  restorePackageTry();
  useUi.setState({ toast: undefined });
  stubFetch(({ url, method }) => (method === 'POST' && url.endsWith('/use') ? new Response(null, { status: 204 }) : json({ error: 'unexpected' }, 500)));
});

describe('package actions', () => {
  it('adds a package to the open diagram and counts the use', () => {
    useDoc.setState({ file: 'd1.json', text: textOf(EMPTY), saved: textOf(EMPTY), loading: false });
    applyPackageToOpen(PACK, 'oak', 'brand', 'Pedidos');
    expect(currentFileDoc()?.packages).toMatchObject({ 'oak/brand': { version: 2 } });
    expect(useUi.getState().toast).toBe('Paquete agregado a «Pedidos»');
  });

  it('queues a package for a diagram that is not open yet and applies it when its content is there', () => {
    queuePackageUse('d2', PACK, 'oak', 'brand', 'Plan');
    expect(applyPendingPackageUse('d2')).toBe(false);
    useDoc.setState({ file: 'd2.json', text: textOf(EMPTY), saved: textOf(EMPTY), loading: false });
    expect(applyPendingPackageUse('d2')).toBe(true);
    expect(currentFileDoc()?.packages).toMatchObject({ 'oak/brand': { version: 2 } });
    expect(applyPendingPackageUse('d2')).toBe(false);
  });

  it('tries a package without saving and goes back to the exact text', () => {
    const before = textOf(EMPTY);
    useDoc.setState({ file: 'd1.json', text: before, saved: before, loading: false });
    startPackageTry('d1', PACK, 'Brand');
    expect(useDoc.getState().text).not.toBe(before);
    expect(currentFileDoc()?.packages).toMatchObject({ 'oak/brand': { version: 2 } });
    expect(useTry.getState().active).toMatchObject({ docId: 'd1', file: 'd1.json', label: 'Brand', text: before });
    expect(restorePackageTry()).toBe(true);
    expect(useDoc.getState().text).toBe(before);
    expect(useTry.getState().active).toBeUndefined();
  });

  it('turns every change away while trying, so the package is never saved', () => {
    const before = textOf(EMPTY);
    useDoc.setState({ file: 'd1.json', text: before, saved: before, loading: false });
    startPackageTry('d1', PACK, 'Brand');
    const tried = useDoc.getState().text;
    expect(useDoc.getState().edit((doc) => ({ ...doc, nodes: [] }))).toBe(false);
    expect(useDoc.getState().text).toBe(tried);
    expect(useUi.getState().toast).toContain('Probando «Brand»');
    restorePackageTry();
    expect(useDoc.getState()).toMatchObject({ text: before, comparing: false, access: 'edit' });
  });

  it('keeps the changes of another person when the try ends', () => {
    useDoc.setState({ file: 'd1.json', text: textOf(EMPTY), saved: textOf(EMPTY), loading: false });
    startPackageTry('d1', PACK, 'Brand');
    const remote = textOf({ ...EMPTY, title: 'Otra persona' });
    useDoc.setState({ text: remote, saved: remote });
    expect(currentFileDoc()).toMatchObject({ title: 'Otra persona', packages: { 'oak/brand': { version: 2 } } });
    restorePackageTry();
    expect(useDoc.getState().text).toBe(remote);
  });

  it('ends the try when another diagram is opened', () => {
    useDoc.setState({ file: 'd1.json', text: textOf(EMPTY), saved: textOf(EMPTY), loading: false });
    startPackageTry('d1', PACK, 'Brand');
    useDoc.setState({ file: 'd2.json', text: textOf(EMPTY), saved: textOf(EMPTY) });
    expect(useTry.getState().active).toBeUndefined();
    expect(useDoc.getState()).toMatchObject({ text: textOf(EMPTY), comparing: false });
  });

  it('uses the package for good after trying it', () => {
    useDoc.setState({ file: 'd1.json', text: textOf(EMPTY), saved: textOf(EMPTY), loading: false });
    startPackageTry('d1', PACK, 'Brand');
    applyPackageToOpen(PACK, 'oak', 'brand', 'Pedidos');
    expect(useTry.getState().active).toBeUndefined();
    expect(currentFileDoc()?.packages).toMatchObject({ 'oak/brand': { version: 2 } });
  });

  it('refuses a sixth package', () => {
    const packages = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`acme/p${n}`, { version: 1, order: n }]));
    const before = textOf({ ...EMPTY, packages });
    useDoc.setState({ file: 'd1.json', text: before, saved: before, loading: false });
    expect(() => applyPackageToOpen(PACK, 'oak', 'brand', 'Pedidos')).toThrow(/5/);
    expect(useDoc.getState().text).toBe(before);
  });
});

// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { ICON_BYTES_MAX } from 'oak-format/engine/model/limits.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { addIconFiles, iconNameFor, readSvgFile } from './svg-files';
import { BOX_SVG, DOT_SVG, svgFile } from './test-files';

setupDom();

const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] };
const steps = (): number => useDoc.getState().past.length;

describe('readSvgFile', () => {
  it('gives the text of the file as it is', async () => {
    expect(await readSvgFile(svgFile('caja.svg', BOX_SVG))).toEqual({ ok: true, svg: BOX_SVG });
  });

  it('knows an .svg by its name when the system does not say the type', async () => {
    expect(await readSvgFile(new File([BOX_SVG], 'CAJA.SVG'))).toMatchObject({ ok: true });
  });

  it.each([
    ['another kind of file', new File(['x'], 'foto.png', { type: 'image/png' }), /no es un archivo \.svg/],
    ['a file that is too big', svgFile('grande.svg', `<svg viewBox="0 0 1 1">${' '.repeat(ICON_BYTES_MAX)}</svg>`), /32 KB/],
    ['a text that is not a drawing', svgFile('nota.svg', 'hola'), /\.svg/],
    ['a drawing with a DOCTYPE', svgFile('raro.svg', `<!DOCTYPE svg [<!ENTITY a "b">]>${BOX_SVG}`), /./],
  ])('refuses %s and says why', async (_, file, reason) => {
    const reading = await readSvgFile(file);
    expect(reading).toMatchObject({ ok: false, reason: expect.stringMatching(reason) });
  });

  it('says it when the file cannot be read', async () => {
    const file = svgFile('ido.svg', BOX_SVG);
    file.text = () => Promise.reject(new Error('NotReadableError'));
    expect(await readSvgFile(file)).toEqual({ ok: false, reason: 'no se pudo leer el archivo' });
  });
});

describe('iconNameFor', () => {
  it.each([
    ['Mi Camión.svg', 'mi-camion'],
    ['3d-box.svg', 'icono-3d-box'],
    ['图标.svg', 'icono'],
  ])('makes a name of the file from %s', (file, name) => {
    expect(iconNameFor(file, () => false)).toBe(name);
  });

  it('counts until a name is free', () => {
    const taken = new Set(['caja', 'caja-2']);
    expect(iconNameFor('caja.svg', (name) => taken.has(name))).toBe('caja-3');
  });
});

describe('addIconFiles', () => {
  beforeEach(() => openPartDoc(FLOW, 'flow'));

  it('puts every good file in one undo step, and says what is wrong with the others', async () => {
    const out = await addIconFiles([svgFile('caja.svg', BOX_SVG), svgFile('caja.svg', DOT_SVG), new File(['x'], 'foto.png')]);
    expect(out).toEqual({ names: ['caja', 'caja-2'], problems: ['foto.png no se agregó: no es un archivo .svg'] });
    expect(docNow()).toMatchObject({ format: 2, icons: { caja: BOX_SVG, 'caja-2': DOT_SVG } });
    expect(steps()).toBe(1);
  });

  it('does not repeat a drawing that the file already has', async () => {
    await addIconFiles([svgFile('caja.svg', BOX_SVG)]);
    expect(await addIconFiles([svgFile('otra.svg', BOX_SVG)])).toEqual({ names: ['caja'], problems: [] });
    expect(getAt(docNow(), 'icons')).toEqual({ caja: BOX_SVG });
    expect(steps()).toBe(1);
  });

  it('writes nothing when every file is refused', async () => {
    expect((await addIconFiles([svgFile('nota.svg', 'hola')])).names).toEqual([]);
    expect(docNow()).toEqual(FLOW);
  });

  it('writes nothing in another document or page that was opened while the file was read', async () => {
    const adding = addIconFiles([svgFile('caja.svg', BOX_SVG)]);
    openPartDoc(FLOW, 'flow', [], 'other.json');
    expect((await adding).names).toEqual([]);
    expect(docNow()).toEqual(FLOW);
    expect(useUi.getState().toast).toContain('otro diagrama');
  });

  it('puts them in the level that is asked for', async () => {
    openPartDoc({ type: 'pages', pages: [{ id: 'uno', diagram: FLOW }] }, 'pages');
    await addIconFiles([svgFile('caja.svg', BOX_SVG)], 'file');
    await addIconFiles([svgFile('punto.svg', DOT_SVG)], 'page');
    expect(currentFileDoc()).toMatchObject({ format: 2, icons: { caja: BOX_SVG }, pages: [{ diagram: { icons: { punto: DOT_SVG } } }] });
  });
});

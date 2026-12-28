import { describe, expect, it } from 'vitest';
import { guideText } from '../guide.js';
import { guideBook } from './guide-book.js';
import { conversions } from './kept-type.js';
import { asksToConvert, names, plainChapters } from './request-words.js';

const BOOK = guideBook('oak', guideText('dsl'));

describe('the chapters that go with a request', () => {
  it.each([
    ['Anima esto', ['motion', 'actions']],
    ['haz una animación', ['motion', 'actions']],
    ['Animate this', ['motion', 'actions']],
    ['que un paquete viaje de A a B', ['motion', 'actions']],
    ['pinta de rojo la API', ['styles']],
    ['mueve la caja a la derecha', []],
    ['a map of animals', []],
    ['Renombra B', []],
    ['agrega un gantt al lado', []],
  ])('%s', (prompt, chapters) => {
    expect(plainChapters(BOOK, prompt, false).sort()).toEqual([...chapters].sort());
  });

  it('a new diagram brings the chapter of the type that it names', () => {
    expect(plainChapters(BOOK, 'Un diagrama de secuencia del login', true)).toEqual(['sequence']);
    expect(plainChapters(BOOK, 'convierte esto en un gantt', false)).toEqual(['gantt']);
  });

  it('a name is a whole word', () => {
    expect(names('Renombra Servicio 31 ya', 'servicio 3')).toBe(false);
    expect(names('Renombra «Servicio 3»', 'servicio 3')).toBe(true);
    expect(names('cañón', 'ca')).toBe(false);
  });
});

describe('another type of diagram', () => {
  it.each([
    ['conviértelo en un gantt', true],
    ['Convert it to a flow', true],
    ['cambia el tipo de diagrama', true],
    ['anima el flujo', false],
    ['agrega un nodo de tipo decisión', false],
  ])('%s: %s', (prompt, asks) => expect(asksToConvert(prompt)).toBe(asks));

  const page = (id: string, type: string): { id: string; diagram: { type: string } } => ({ id, diagram: { type } });
  const pages = (...list: ReturnType<typeof page>[]): { type: string; pages: ReturnType<typeof page>[] } => ({ type: 'pages', pages: list });

  it('is found in a file and in its pages', () => {
    expect(conversions({ type: 'flow' }, { type: 'flow' })).toEqual([]);
    expect(conversions({ type: 'flow' }, { type: 'architecture' })).toEqual([{ from: 'flow', to: 'architecture' }]);
    expect(conversions({}, { type: 'flow' })).toEqual([]);
    expect(conversions(pages(page('a', 'flow'), page('b', 'er')), pages(page('a', 'state'), page('c', 'er')))).toEqual([{ page: 'a', from: 'flow', to: 'state' }]);
  });

  it('a diagram that goes in a page is the same one', () => {
    expect(conversions({ type: 'flow' }, pages(page('a', 'flow'), page('b', 'er')))).toEqual([]);
    expect(conversions({ type: 'flow' }, pages(page('a', 'er')))).toEqual([{ from: 'flow', to: 'pages' }]);
  });
});

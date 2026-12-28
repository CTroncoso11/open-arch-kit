import { describe, expect, it } from 'vitest';
import { opensBlock } from './oak-indent';

const HEAD = 'architecture right format 2\n';
const DATA = 'architecture right format 3\n';
const opens = (marked: string): boolean => {
  const caret = marked.indexOf('|');
  return opensBlock(marked.slice(0, caret) + marked.slice(caret + 1), caret);
};

describe('the indent of the next line', () => {
  it.each([
    `${HEAD}motion salta 700ms|`,
    `${HEAD}animate scene|`,
    `${HEAD}animate scene\n  step : Uno|`,
    `${HEAD}zone nube "Nube"|`,
    `${DATA}dataset pedidos|`,
    `${DATA}packet pedido "Pedido"|`,
    `${DATA}scenario caida "Base"|`,
    `${DATA}scenario caida\n  step : Uno|`,
    `${DATA}on tap api [hint: ring]|`,
    `${DATA}trace "GET /inicio" [limit: 250ms]|`,
    'er\nentity cliente "Cliente"|',
    'class\nclass Cliente|',
  ])('grows after %s', (marked) => expect(opens(marked)).toBe(true));

  it.each([
    `${DATA}body compra json "{}"|`,
    `${HEAD}motion "Motor"|`,
    `${HEAD}step "Paso"|`,
    `${HEAD}motion salta| 700ms`,
    'flow right\na "A"\nanimate scene\n  step a|',
    `${HEAD}packet pedido "Pedido"|`,
    `${HEAD}a "A"|`,
    `${HEAD}|`,
  ])('stays the same after %s', (marked) => expect(opens(marked)).toBe(false));
});

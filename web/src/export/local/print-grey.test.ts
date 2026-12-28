// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { flattenPrintGrey, greyOf } from './print-grey';

describe('greyOf', () => {
  it.each([
    ['rgb(255, 0, 0)', 'rgb(54, 54, 54)'],
    ['rgba(0, 255, 0, 0.5)', 'rgba(182, 182, 182, 0.5)'],
    ['color(srgb 0 0 1)', 'rgb(18, 18, 18)'],
    ['color(srgb 1 0 0 / 0.25)', 'rgba(54, 54, 54, 0.25)'],
  ])('turns %s into %s', (colour, grey) => expect(greyOf(colour)).toBe(grey));

  it.each(['rgb(17, 17, 17)', 'none', 'url("#gradient")', 'context-stroke', ''])('leaves %s as it is', (colour) => expect(greyOf(colour)).toBeUndefined());
});

describe('flattenPrintGrey', () => {
  const sheet = (theme: string): Document => {
    document.body.innerHTML = `<div class="${theme}"><p style="color:rgb(255,0,0)">out</p><svg><rect style="fill:rgb(255,0,0)"/><image/></svg></div>`;
    return document;
  };

  it('writes the greys in the drawing only and removes its filter', () => {
    const doc = sheet('oak-theme-print');
    flattenPrintGrey(doc);
    expect(doc.querySelector('rect')?.style.getPropertyValue('fill')).toBe('rgb(54, 54, 54)');
    expect(doc.querySelector('image')?.getAttribute('style')).toContain('grayscale(1)');
    expect(doc.querySelector('p')?.style.color).toBe('rgb(255, 0, 0)');
    expect(doc.head.lastElementChild?.textContent).toContain('filter: none');
  });

  it('does not touch the other themes', () => {
    const doc = sheet('oak-theme-dark');
    const before = doc.documentElement.outerHTML;
    flattenPrintGrey(doc);
    expect(doc.documentElement.outerHTML).toBe(before);
  });
});

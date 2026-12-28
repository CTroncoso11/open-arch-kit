// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { connectorsTexts } from '../../../../../src/i18n/connectors.ts';
import { setupDom } from '../../../test/setup-dom';
import { SiteMark } from './SiteMark';
import { Sketch } from './Sketch';
import { SITES } from './sites';

setupDom();

describe('SiteMark', () => {
  it.each(SITES.map(({ id }) => id))('draws the mark of %s in a 28 px tile', (site) => {
    const { container } = render(<SiteMark site={site} />);
    const tile = container.firstElementChild;
    if (!(tile instanceof HTMLElement)) throw new Error('Falta la marca');
    expect(tile.getAttribute('aria-hidden')).toBe('true');
    expect(tile.className).toContain('size-7');
    expect(tile.className).toContain('rounded-lg');
    const path = tile.querySelector('svg path');
    expect(path?.getAttribute('d')).toBeTruthy();
  });
});

describe('Sketch', () => {
  it.each(SITES.map(({ id }) => id))('draws %s with the whole diagram inside the same frame', (site) => {
    render(<Sketch site={site} title="Pedidos" url="https://oak.test/e/t" picture="blob:oak" failed={false} />);
    const texts = connectorsTexts();
    const sketch = screen.getByRole('img', { name: texts.sketch(texts.names[site]) });
    expect(sketch.className).toContain('h-52');
    const img = sketch.querySelector('img');
    if (!(img instanceof HTMLImageElement)) throw new Error('Falta el diagrama');
    expect(img.getAttribute('src')).toBe('blob:oak');
    expect(img.className).toContain('size-full');
    expect(img.className).toContain('object-contain');
    expect(img.parentElement?.className).toContain('absolute');
    expect(img.closest('.relative')?.className).toContain('bg-[#fcfaf7]');
  });

  it.each(['slack', 'teams', 'jira'] as const)('shows the link of the page in %s apart from the picture, and keeps its line without one', (site) => {
    const texts = connectorsTexts();
    const { rerender } = render(<Sketch site={site} title="Pedidos" url="https://oak.test/e/t" picture="blob:oak" failed={false} />);
    expect(screen.getByRole('img').textContent).toContain('https://oak.test/e/t');
    expect(screen.getByText(texts.withLink).parentElement?.querySelector('img')).toBeNull();
    expect(screen.getByText(texts.withImage).parentElement?.querySelector('img')).toBeTruthy();
    const row = screen.getByText('https://oak.test/e/t').parentElement?.className;
    rerender(<Sketch site={site} title="Pedidos" url={undefined} picture="blob:oak" failed={false} />);
    expect(screen.getByRole('img').textContent).not.toContain('https');
    expect([...screen.getByRole('img').querySelectorAll('span')].map((span) => span.className)).toContain(row);
  });

  it('keeps the frame height while it loads and when it fails', () => {
    const texts = connectorsTexts();
    const { rerender } = render(<Sketch site="notion" title="Pedidos" url={undefined} picture={undefined} failed={false} />);
    expect(screen.getByRole('img').className).toContain('h-52');
    expect(screen.getByText(texts.sketchLoading)).toBeTruthy();
    expect(screen.getByRole('img').querySelector('img')).toBeNull();

    rerender(<Sketch site="notion" title="Pedidos" url={undefined} picture="blob:oak" failed />);
    expect(screen.getByRole('img').className).toContain('h-52');
    expect(screen.getByText(texts.sketchFailed)).toBeTruthy();
    expect(screen.getByRole('img').querySelector('img')).toBeNull();
  });
});

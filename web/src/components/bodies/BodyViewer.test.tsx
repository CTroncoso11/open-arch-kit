// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Body } from 'oak-format/engine/model/data/types.js';
import { setupDom } from '../../test/setup-dom';
import { BodyViewer } from './BodyViewer';

setupDom();

const BODY: Body = { format: 'json', title: 'Pedido', text: '{\n  "id": 1,\n  "items": [1, 2],\n  "token": "tok_9f2",\n  "html": "<img src=x onerror=alert(1)>"\n}' };
const tab = (name: string): HTMLElement => screen.getByRole('tab', { name });
const page = (): string => document.body.textContent ?? '';

describe('the body viewer', () => {
  it('shows the head line and the text with private values covered until asked', async () => {
    render(<BodyViewer body={BODY} />);
    expect(document.querySelector('[data-head]')?.textContent).toContain('Content-Type: application/json');
    expect(page()).not.toContain('tok_9f2');
    expect(page()).toContain('•••');
    await userEvent.click(screen.getByRole('button', { name: /Mostrar datos privados/ }));
    expect(page()).toContain('tok_9f2');
  });

  it('never puts the HTML of a body in the page', () => {
    render(<BodyViewer body={BODY} />);
    expect(document.querySelector('img')).toBeNull();
    expect(page()).toContain('<img src=x onerror=alert(1)>');
  });

  it('has a tree that the arrows open and close', async () => {
    render(<BodyViewer body={BODY} />);
    await userEvent.click(tab('Árbol'));
    const items = (): number => screen.getAllByRole('treeitem').length;
    expect(items()).toBe(7);
    (screen.getAllByRole('treeitem')[0] as HTMLElement).focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(document.activeElement?.textContent).toContain('items');
    await userEvent.keyboard('{ArrowLeft}');
    expect([items(), document.activeElement?.getAttribute('aria-expanded')]).toEqual([5, 'false']);
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect([items(), document.activeElement?.textContent]).toEqual([7, expect.stringContaining('0')]);
    await userEvent.keyboard('{ArrowLeft}');
    expect(document.activeElement?.textContent).toContain('items');
  });

  it('copies what is on screen', async () => {
    const writeText = vi.fn(async () => undefined);
    render(<BodyViewer body={BODY} />);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }));
    expect(await screen.findByText('Copiado')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(expect.not.stringContaining('tok_9f2'));
  });

  it('compares with another body and covers what is private there', async () => {
    render(<BodyViewer body={BODY} compareWith={{ format: 'json', text: '{"id":2,"token":"old_tok","extra":true}' }} />);
    await userEvent.click(tab('Cambios'));
    expect(page()).not.toContain('old_tok');
    expect([...document.querySelectorAll('[data-change]')].map((li) => li.getAttribute('data-change'))).toEqual(expect.arrayContaining(['other', 'gone', 'new']));
  });

  it('shows problem details and GraphQL in their own tabs', async () => {
    const { rerender } = render(<BodyViewer body={{ format: 'json', type: 'application/problem+json', text: '{"title":"Sin stock","status":409}' }} />);
    await userEvent.click(tab('Problema'));
    expect(page()).toContain('Sin stock');
    rerender(<BodyViewer body={{ format: 'json', text: '{"query":"query { pedido(id: 1) { id } }","variables":{"password":"p4"}}' }} />);
    await userEvent.click(tab('GraphQL'));
    expect(page()).toContain('Variables');
    expect(page()).not.toContain('p4');
  });

  it('says the error at its line, also while editing, and saves the text', async () => {
    const onChange = vi.fn();
    render(<BodyViewer body={{ format: 'json', text: '{\n  "a": 1,\n  oops\n}' }} onChange={onChange} />);
    expect(screen.getByRole('alert').textContent).toMatch(/^Línea 3:/);
    expect(document.querySelector('[data-line="3"]')?.textContent).toContain('! 3');
    await userEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(document.querySelector('[data-gutter="3"]')?.className).toContain('bg-risk');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '{"a":2}' } });
    expect(screen.getByRole('alert').textContent).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(onChange).toHaveBeenCalledWith('{"a":2}');
  });

  it.each(['Guardar', 'Cancelar'])('comes into sight again after %s', async (end) => {
    const seen = vi.spyOn(Element.prototype, 'scrollIntoView');
    render(<BodyViewer body={{ format: 'json', text: '{}' }} onChange={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(seen).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: end }));
    expect(seen).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
    expect((seen.mock.contexts[0] as Element).contains(screen.getByRole('button', { name: 'Editar' }))).toBe(true);
  });

  it('does not let edit what is covered', () => {
    render(<BodyViewer body={BODY} onChange={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Editar' })).toHaveProperty('disabled', true);
  });

  it('stays fast with 64 KB and shows the rest on demand', async () => {
    const text = `[\n${Array.from({ length: 3000 }, (_, i) => `  {"id": ${i}}`).join(',\n')}\n]`;
    const started = performance.now();
    render(<BodyViewer body={{ format: 'json', text }} />);
    expect(document.querySelectorAll('[data-line]').length).toBe(200);
    expect(performance.now() - started).toBeLessThan(4_000);
    await userEvent.click(screen.getByRole('button', { name: /Mostrar más/ }));
    expect(document.querySelectorAll('[data-line]').length).toBe(1200);
  });
});

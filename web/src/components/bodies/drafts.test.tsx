// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Body } from 'oak-format/engine/model/data/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { setupDom } from '../../test/setup-dom';
import { openPartDoc } from '../inspector/parts/test-utils';
import { BodyViewer } from './BodyViewer';
import { useBodyDrafts } from './drafts';

setupDom();

const FLOW: JsonObject = { type: 'flow', nodes: [], edges: [] };
const body = (text: string): Body => ({ format: 'json', text });
const field = (): HTMLTextAreaElement => screen.getByRole<HTMLTextAreaElement>('textbox');
const press = (name: string): Promise<void> => userEvent.click(screen.getByRole('button', { name }));
const write = (value: string): boolean => fireEvent.change(field(), { target: { value } });

beforeEach(() => {
  openPartDoc(FLOW, 'flow', [], 'one.json');
  useBodyDrafts.setState({ drafts: {} });
});

describe('a body that another person changes while it is edited', () => {
  const edited = async () => {
    const onChange = vi.fn((_text: string) => true);
    const view = render(<BodyViewer name="order" body={body('{"a":1}')} onChange={onChange} />);
    await press('Editar');
    write('{"mine":1}');
    view.rerender(<BodyViewer name="order" body={body('{"theirs":1}')} onChange={onChange} />);
    return onChange;
  };

  it('is not written over: both texts are shown and saving waits for the choice', async () => {
    const onChange = await edited();
    expect(screen.getByRole('button', { name: 'Guardar' })).toHaveProperty('disabled', true);
    expect(screen.getByLabelText('Lo que dice ahora el archivo').textContent).toBe('{"theirs":1}');
    expect(field().value).toBe('{"mine":1}');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('can be replaced by mine, once I say so', async () => {
    const onChange = await edited();
    await press('Seguir con el mío');
    await press('Guardar');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('{"mine":1}');
  });

  it('can replace mine', async () => {
    const onChange = await edited();
    await press('Usar ese');
    expect(field().value).toBe('{"theirs":1}');
    await press('Guardar');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('is followed while nothing was written', async () => {
    const view = render(<BodyViewer name="order" body={body('{"a":1}')} onChange={() => true} />);
    await press('Editar');
    view.rerender(<BodyViewer name="order" body={body('{"theirs":1}')} onChange={() => true} />);
    expect(field().value).toBe('{"theirs":1}');
    expect(screen.getByRole('button', { name: 'Guardar' })).toHaveProperty('disabled', false);
  });
});

describe('a body that is being written', () => {
  it('stays with its document and waits for the person', async () => {
    render(<BodyViewer name="order" body={body('{"a":1}')} onChange={() => true} />);
    await press('Editar');
    write('{"mine":1}');
    act(() => openPartDoc(FLOW, 'flow', [], 'two.json'));
    expect(screen.queryByRole('textbox')).toBeNull();
    act(() => openPartDoc(FLOW, 'flow', [], 'one.json'));
    expect(field().value).toBe('{"mine":1}');
  });

  it('is kept when the document does not take it', async () => {
    render(<BodyViewer name="order" body={body('{"a":1}')} onChange={() => false} />);
    await press('Editar');
    write('{"mine":1}');
    await press('Guardar');
    expect(field().value).toBe('{"mine":1}');
  });
});

// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commentsOf } from 'oak-format/engine/model/comments.js';
import type { Box, JsonObject } from 'oak-format/engine/model/model.js';
import { commentAuthor, startComment, useComments } from '../../store/comments';
import { usePresence } from '../../store/presence';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { setActiveCanvas } from '../canvas/registry';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { AuthorDialog } from './AuthorDialog';
import { CommentsPanel } from './CommentsPanel';

setupDom();

const DOC: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }],
  edges: [],
  comments: [
    { id: 'c1', x: 10, y: 10, on: 'a', by: 'Ana', at: '2026-12-14T10:00:00Z', text: '¿Falta validar?' },
    { id: 'c2', x: 50, y: 60, by: 'Luis', at: '2026-12-14T11:00:00Z', text: 'Ya está', resolved: true, replies: [{ by: 'agente', at: '2026-12-14T12:00:00Z', text: 'Hecho' }] },
  ],
};

const thread = (n: number) => within(screen.getByRole('article', { name: `Comentario ${n}` }));
let reveal: (box: Box) => void;

beforeEach(() => {
  if (typeof CSS === 'undefined') vi.stubGlobal('CSS', { escape: (s: string) => s });
  openPartDoc(DOC, 'flow');
  useComments.setState({ open: true, author: 'Eva' });
  usePresence.getState().rename('Eva');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  Object.defineProperty(svg, 'getScreenCTM', { value: () => null });
  reveal = vi.fn();
  setActiveCanvas({ svg: () => svg, centerPoint: () => undefined, cancelGesture: () => false, reveal });
});

afterEach(() => setActiveCanvas(undefined));

describe('CommentsPanel', () => {
  it('shows unresolved threads by default and all of them without the filter', async () => {
    render(<CommentsPanel />);
    expect(screen.getByText('1 sin resolver · 2 en total')).toBeTruthy();
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(thread(1).getByText('en a')).toBeTruthy();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Solo sin resolver' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(thread(2).getByText('Hecho')).toBeTruthy();
  });

  it('replies, resolves, reopens and deletes, each as one undo step', async () => {
    const user = userEvent.setup();
    useComments.setState({ unresolvedOnly: false });
    render(<CommentsPanel />);
    await user.type(thread(1).getByRole('textbox', { name: 'Responder' }), 'Sí, falta{Enter}');
    expect(commentsOf(docNow())[0]?.replies).toEqual([{ by: 'Eva', at: expect.any(String), text: 'Sí, falta' }]);
    await user.click(thread(1).getByRole('button', { name: 'Resolver' }));
    expect(commentsOf(docNow())[0]?.resolved).toBe(true);
    await user.click(thread(2).getByRole('button', { name: 'Reabrir' }));
    expect(commentsOf(docNow())[1]?.resolved).toBe(false);
    await user.click(thread(2).getByRole('button', { name: 'Eliminar' }));
    expect(commentsOf(docNow()).map((c) => c.id)).toEqual(['c1']);
    expect(useDoc.getState().past).toHaveLength(4);
  });

  it('clicking a thread focuses it and brings its pin into view', async () => {
    render(<CommentsPanel />);
    await userEvent.click(thread(1).getByRole('button', { name: /Ver en el lienzo|¿Falta validar\?/ }));
    expect(useComments.getState().focus).toBe('c1');
    expect(reveal).toHaveBeenCalledWith({ x: -10, y: -10, w: 40, h: 40 });
  });

  it('writes a new comment from the draft with the stored author', async () => {
    const user = userEvent.setup();
    render(<CommentsPanel />);
    startComment({ at: { x: 200, y: 120 }, on: 'a' });
    await user.type(await screen.findByRole('textbox', { name: 'Texto del comentario' }), 'Nuevo');
    await user.click(screen.getByRole('button', { name: 'Comentar' }));
    const made = commentsOf(docNow())[2];
    expect(made).toMatchObject({ id: 'c', x: 200, y: 120, on: 'a', by: 'Eva', text: 'Nuevo', resolved: false });
    expect(useComments.getState().focus).toBe('c');
  });

  it('asks once to confirm the presence name; the chip and the comments then share it', async () => {
    const user = userEvent.setup();
    useComments.setState({ author: undefined });
    usePresence.setState({ me: { name: 'Invitado 13', color: '#c2255c' } });
    render(<AuthorDialog />);
    startComment({ at: { x: 0, y: 0 } });
    const input = await screen.findByRole('textbox', { name: 'Nombre', hidden: true });
    expect(input).toHaveProperty('value', 'Invitado 13');
    await user.clear(input);
    await user.type(input, 'Marta{Enter}');
    expect(useComments.getState()).toMatchObject({ author: 'Marta', askAuthor: false });
    expect(usePresence.getState().me.name).toBe('Marta');
    expect(commentAuthor()).toBe('Marta');
    usePresence.getState().rename('Marta López');
    expect(commentAuthor()).toBe('Marta López');
    expect(JSON.parse(localStorage.getItem('oak-comments') ?? '{}')).toMatchObject({ state: { author: 'Marta' } });
  });
});

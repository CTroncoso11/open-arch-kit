// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { commentsOf } from 'oak-format/engine/model/comments.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useComments } from '../../store/comments';
import { useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { CommentsPanel } from './CommentsPanel';

setupDom();

const commented = (at: string): JsonObject => ({ type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [], comments: [{ id: 'c1', x: 1, y: 1, by: 'Ann', at, text: 'Note' }] });
const ONE = commented('2026-01-01T10:00:00Z');
const TWO = commented('2026-01-02T10:00:00Z');
const PAGES: JsonObject = { type: 'pages', pages: [{ id: 'first', diagram: ONE }, { id: 'second', diagram: TWO }] };

const open = (doc: JsonObject, path: string): void => act(() => openPartDoc(doc, 'flow', [], path));
const replyBox = (): HTMLInputElement => within(screen.getByRole('article')).getByRole<HTMLInputElement>('textbox');
const newBox = (): HTMLTextAreaElement | null => screen.queryByRole<HTMLTextAreaElement>('textbox', { name: 'Texto del comentario' });
const place = (): void => act(() => useComments.getState().setDraft({ at: { x: 5, y: 5 }, on: 'a' }));

beforeEach(() => {
  open({ type: 'flow', nodes: [], edges: [] }, 'none.json');
  useComments.setState({ open: true, author: 'Eve', draft: undefined, written: {} });
});

describe('a half-written comment', () => {
  it('stays with its file, and waits there', async () => {
    open(ONE, 'one.json');
    render(<CommentsPanel />);
    place();
    await userEvent.type(newBox() as HTMLTextAreaElement, 'about one');
    await userEvent.type(replyBox(), 'reply for one');

    open(TWO, 'two.json');
    expect(newBox()).toBeNull();
    expect(replyBox().value).toBe('');
    place();
    expect(newBox()?.value).toBe('');

    open(ONE, 'one.json');
    expect(newBox()?.value).toBe('about one');
    expect(replyBox().value).toBe('reply for one');
    await userEvent.type(replyBox(), '{Enter}');
    expect(commentsOf(docNow())[0]?.replies.map((r) => r.text)).toEqual(['reply for one']);
    expect(replyBox().value).toBe('');
  });

  it('stays with its page, however the first page was opened', async () => {
    open(PAGES, 'book.json');
    render(<CommentsPanel />);
    await userEvent.type(replyBox(), 'for the first');
    act(() => useDoc.getState().setPage('second'));
    expect(replyBox().value).toBe('');
    act(() => useDoc.getState().setPage('first'));
    expect(replyBox().value).toBe('for the first');
  });

  it('does not pass to a later thread with the same id', async () => {
    open(ONE, 'one.json');
    render(<CommentsPanel />);
    await userEvent.type(replyBox(), 'for the old thread');
    open(TWO, 'one.json');
    expect(replyBox().value).toBe('');
  });
});

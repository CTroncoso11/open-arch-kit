// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachCollab, detachCollab, pendingWork, useDoc, type CollabLink } from './doc';
import { keepPage, takeKeptPage } from './kept-page';

const link = (over: Partial<CollabLink>): CollabLink => ({ access: 'edit', online: () => true, push: vi.fn(), undo: vi.fn(), redo: vi.fn(), hold: vi.fn(), ...over });

afterEach(() => {
  detachCollab();
  sessionStorage.clear();
});

describe('what leaving a shared document would lose', () => {
  it('nothing, also when its text does not parse: everybody has that text', () => {
    attachCollab('a.json', link({ typed: () => 'invalid' }));
    expect(pendingWork()).toBe('none');
  });

  it('text that is still being turned into changes', () => {
    attachCollab('a.json', link({ typed: () => 'converting' }));
    expect(pendingWork()).toBe('unsaved');
  });

  it('what the server does not have yet', () => {
    attachCollab('a.json', link({ online: () => false }));
    expect(pendingWork()).toBe('sending');
  });
});

describe('the open page over a reload', () => {
  it('comes back once, only for its own file', () => {
    keepPage('a.json', 'p2');
    expect(takeKeptPage('b.json')).toBeUndefined();
    keepPage('a.json', 'p2');
    attachCollab('a.json', link({}));
    expect(useDoc.getState().page).toBe('p2');
    expect(takeKeptPage('a.json')).toBeUndefined();
  });
});

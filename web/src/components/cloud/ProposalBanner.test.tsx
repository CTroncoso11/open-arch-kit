// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DOC_META } from 'oak-sync';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { bindDoc } from '../../sync/binding';
import { PROPOSAL_KEY } from '../../sync/proposal';
import { IDLE_SYNC, useSync } from '../../sync/status';
import { sync } from '../../sync/yjs';
import { setupDom } from '../../test/setup-dom';
import { NoticeSlot } from '../shell/isles/places';
import { ProposalBanner } from './ProposalBanner';

const renderBanner = () =>
  render(
    <>
      <NoticeSlot />
      <ProposalBanner />
    </>,
  );

const open = vi.hoisted(() => ({ doc: undefined as Y.Doc | undefined, listeners: new Set<(doc: Y.Doc | undefined) => void>() }));

vi.mock('../../sync/session', () => ({
  subscribeOpenDoc(listener: (doc: Y.Doc | undefined) => void) {
    open.listeners.add(listener);
    listener(open.doc);
    return () => open.listeners.delete(listener);
  },
}));

setupDom();

const node = (id: string): JsonObject => ({ id, label: id.toUpperCase() });
const PROPOSAL: JsonObject = {
  source: { repo: 'shop', commit: 'abc1234def', at: '2026-12-17T10:00:00Z' },
  summary: { added: 1, removed: 0, changed: 0 },
  base: { type: 'flow', nodes: [node('a')] },
  content: { type: 'flow', nodes: [node('a'), node('b')] },
};

let ydoc: Y.Doc;
let unbind: (() => void) | undefined;

const propose = (proposal: JsonObject): void =>
  act(() => {
    ydoc.transact(() => {
      ydoc.getMap(DOC_META).set(PROPOSAL_KEY, proposal);
    }, 'link');
  });
const ids = (): unknown[] => {
  const nodes = sync.readDoc(ydoc).nodes;
  return Array.isArray(nodes) ? nodes.filter(isObject).map((n) => n.id) : [];
};

beforeEach(() => {
  ydoc = new Y.Doc();
  sync.setDoc(ydoc, { type: 'flow', nodes: [node('a')], edges: [] }, 'seed');
  unbind = bindDoc(ydoc, { file: 'd1.json', access: 'edit', online: () => true });
  open.doc = ydoc;
  useSync.setState({ ...IDLE_SYNC, docId: 'd1', role: 'owner', access: 'edit', status: 'online', synced: true });
});

afterEach(() => {
  unbind?.();
  open.doc = undefined;
  useSync.setState(IDLE_SYNC);
});

describe('ProposalBanner', () => {
  it('shows nothing without a proposal', () => {
    renderBanner();
    expect(screen.queryByRole('region', { name: 'Propuesta del conector' })).toBeNull();
  });

  it('says how many changes from which commit, lists them, and applies them', async () => {
    renderBanner();
    propose(PROPOSAL);
    const banner = screen.getByRole('region', { name: 'Propuesta del conector' });
    expect(banner.textContent).toContain('El conector propone 1 cambio desde el commit abc1234');

    await userEvent.click(screen.getByRole('button', { name: 'Ver' }));
    const list = screen.getByRole('list', { name: 'Cambios propuestos' });
    expect(list.textContent).toContain('Nuevo');
    expect(list.textContent).toContain('B');

    await userEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(ids()).toEqual(['a', 'b']);
    expect(ydoc.getMap(DOC_META).has(PROPOSAL_KEY)).toBe(false);
    expect(screen.queryByRole('region', { name: 'Propuesta del conector' })).toBeNull();
    expect(useUi.getState().toast).toBe('Propuesta aplicada. Ctrl+Z la deshace.');
    act(() => useDoc.getState().undo());
    expect(ids()).toEqual(['a']);
  });

  it('says what changes of the animation in words, without the names of its parts', async () => {
    renderBanner();
    propose({ ...PROPOSAL, content: { type: 'flow', nodes: [node('a')], packets: { r201: {} }, animate: { steps: [{ ids: ['a'] }] } } });
    await userEvent.click(screen.getByRole('button', { name: 'Ver' }));
    expect(screen.getByRole('list', { name: 'Cambios propuestos' }).textContent).toBe('animación: 1 paso nuevo, 1 paquete de datos nuevo');
  });

  it('discards the proposal without touching the diagram', async () => {
    renderBanner();
    propose(PROPOSAL);
    await userEvent.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(ydoc.getMap(DOC_META).has(PROPOSAL_KEY)).toBe(false);
    expect(ids()).toEqual(['a']);
    expect(screen.queryByRole('region', { name: 'Propuesta del conector' })).toBeNull();
  });

  it('a newer proposal replaces the one shown', () => {
    renderBanner();
    propose(PROPOSAL);
    propose({ ...PROPOSAL, source: { repo: 'shop', commit: 'fff0000aaa', at: '2026-12-17T11:00:00Z' } });
    expect(screen.getByRole('region', { name: 'Propuesta del conector' }).textContent).toContain('desde el commit fff0000');
  });

  it('shows read-only people the proposal and its list, without actions', async () => {
    useSync.setState({ role: 'view', access: 'view' });
    renderBanner();
    propose(PROPOSAL);
    expect(screen.queryByRole('button', { name: 'Aplicar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Descartar' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Ver' }));
    expect(screen.getByRole('list', { name: 'Cambios propuestos' }).textContent).toContain('B');
  });

  it('without the diagram (too big) shows the summary and how to apply it', async () => {
    renderBanner();
    propose({ source: { repo: 'shop', at: '2026-12-17T10:00:00Z' }, summary: { added: 900, removed: 2, changed: 5 } });
    const banner = screen.getByRole('region', { name: 'Propuesta del conector' });
    expect(banner.textContent).toContain('El conector propone 907 cambios');
    expect(banner.textContent).not.toContain('desde el commit');
    expect(banner.textContent).toContain('sin --propose');
    expect(screen.queryByRole('button', { name: 'Aplicar' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Ver' }));
    expect(screen.getByRole('list', { name: 'Cambios propuestos' }).textContent).toContain('900 nuevos · 2 quitados · 5 con cambios');
  });
});

import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import type { LiveFile, Vocab } from '../api/schemas';
import { useComments } from '../store/comments';
import { useDoc } from '../store/doc';
import { usePresence } from '../store/presence';
import { usePreview } from '../store/preview';
import { useSelection } from '../store/selection';
import { useTools } from '../store/tools';
import { useUi } from '../store/ui';
import { useWorkspace } from '../store/workspace';

export interface FetchCall {
  url: string;
  method: string;
  body: unknown;
}

export type FetchHandler = (call: FetchCall) => Response;

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const notFound = (): Response => new Response('No existe', { status: 404 });

const urlOf = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/** Stubs global fetch with `handler` and returns the list of calls it receives, in order. */
export function stubFetch(handler: FetchHandler): FetchCall[] {
  const calls: FetchCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = init?.body;
    const call: FetchCall = { url: urlOf(input), method: init?.method ?? 'GET', body: typeof raw === 'string' ? JSON.parse(raw) : undefined };
    calls.push(call);
    return handler(call);
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

export const EMPTY_VOCAB: Vocab = { tech: [], icons: [], enums: {} };

export function liveFile(path: string, kind: LiveFile['kind'], format: LiveFile['format'], title = ''): LiveFile {
  return { path, kind, format, title, valid: true };
}

function installDomPolyfills(): void {
  Element.prototype.scrollIntoView = function scrollIntoView(): void {};
  const proto = HTMLDialogElement.prototype;
  proto.showModal = function showModal(this: HTMLDialogElement): void {
    this.setAttribute('open', '');
  };
  proto.show = proto.showModal;
  proto.close = function close(this: HTMLDialogElement): void {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

const initial = {
  ui: useUi.getState(),
  doc: useDoc.getState(),
  workspace: useWorkspace.getState(),
  preview: usePreview.getState(),
  selection: useSelection.getState(),
  tools: useTools.getState(),
  comments: useComments.getState(),
  presence: usePresence.getState(),
};

export function resetStores(): void {
  useUi.setState(initial.ui, true);
  useDoc.setState(initial.doc, true);
  useWorkspace.setState({ ...initial.workspace, current: undefined }, true);
  usePreview.setState(initial.preview, true);
  useSelection.setState(initial.selection, true);
  useTools.setState(initial.tools, true);
  useComments.setState(initial.comments, true);
  usePresence.setState(initial.presence, true);
}

/** Registers per-test DOM setup: jsdom polyfills (dialog, scrollIntoView), fresh stores and URL, and teardown of renders, stubs and mocks. */
export function setupDom(): void {
  beforeEach(() => {
    installDomPolyfills();
    localStorage.clear();
    history.replaceState(null, '', '/');
    resetStores();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
}

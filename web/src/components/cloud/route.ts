import { useSyncExternalStore } from 'react';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { atPage, pageIn } from '../../store/page-address';

type LegalPage = 'terms' | 'privacy';

export type CloudRoute =
  | { kind: 'home' }
  | { kind: 'doc'; id: string; page: string | undefined }
  | { kind: 'share'; token: string; page: string | undefined }
  | { kind: 'invite'; token: string }
  | { kind: 'connect'; token: string }
  | { kind: 'app'; token: string }
  /** A new diagram from the text of a link; without `text`, the one that waits in this tab. */
  | { kind: 'new'; text: string | undefined }
  | { kind: 'packages' }
  | { kind: 'package'; owner: string; name: string; version: number | undefined; linkKey: string | undefined }
  | { kind: 'legal'; page: LegalPage };

const PATTERN = /^#\/([dstca])\/([^/?#]+)/;
const PACKAGE_PATTERN = /^#\/p\/([^/?#]+)\/([^/?#]+)(?:\/([^/?#]+))?\/?(?:\?(.*))?$/;
const NEW_PATTERN = /^#\/new(?:\/(.*))?$/;
const LEGAL_PATTERN = /^#\/legal\/(terms|privacy)\/?$/;

/** An address cut or written by hand can have a `%` that is not an escape. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function parseRoute(hash: string): CloudRoute {
  const legal = LEGAL_PATTERN.exec(hash);
  if (legal?.[1]) return { kind: 'legal', page: legal[1] === 'terms' ? 'terms' : 'privacy' };
  if (hash === '#/p' || hash === '#/p/' || hash.startsWith('#/p?')) return { kind: 'packages' };
  const pkg = PACKAGE_PATTERN.exec(hash);
  if (pkg?.[1] && pkg[2]) {
    const version = pkg[3] && /^\d+$/.test(pkg[3]) ? Number(pkg[3]) : undefined;
    if (version === undefined && pkg[3] !== undefined) return { kind: 'packages' };
    return { kind: 'package', owner: decoded(pkg[1]), name: decoded(pkg[2]), version, linkKey: new URLSearchParams(pkg[4]).get('key') || undefined };
  }
  const made = NEW_PATTERN.exec(hash);
  if (made) return { kind: 'new', text: made[1] ? decoded(made[1]) : undefined };
  const match = PATTERN.exec(hash);
  if (!match?.[2]) return { kind: 'home' };
  const value = decoded(match[2]);
  if (match[1] === 'd') return { kind: 'doc', id: value, page: pageIn(hash) };
  if (match[1] === 'c') return { kind: 'connect', token: value };
  if (match[1] === 'a') return { kind: 'app', token: value };
  return match[1] === 's' ? { kind: 'share', token: value, page: pageIn(hash) } : { kind: 'invite', token: value };
}

/** The community and the legal pages: they show with or without a session, and over a diagram that stays open. */
export const isPublicRoute = ({ kind }: CloudRoute): boolean => kind === 'packages' || kind === 'package' || kind === 'legal';

export const docHash = (id: string, page?: string): string => atPage(`#/d/${encodeURIComponent(id)}`, page);
export const connectHash = (code: string): string => `#/c/${encodeURIComponent(code)}`;
/** `linkKey` is what opens a package of the level `link`. It stays behind the `#`, which no server and no other site gets. */
export const pkgHash = (owner: string, name: string, version?: number, linkKey?: string): string =>
  `#/p/${encodeURIComponent(owner)}/${encodeURIComponent(name)}${version === undefined ? '' : `/${version}`}${linkKey === undefined ? '' : `?key=${encodeURIComponent(linkKey)}`}`;
/** The terms and the privacy page are in the site, for the whole of Oak. The addresses `#/legal/…` of before go there. */
export const legalUrl = (page: LegalPage): string => `https://openarchkit.dev/${uiLang() === 'es' ? 'es/' : ''}${page}/`;
export const HOME_HASH = '#/';
export const PACKAGES_HASH = '#/p';
export const NEW_HASH = '#/new';

/** Goes to `hash`; `replace` keeps the browser history free of the hop (share links). */
export function navigate(hash: string, replace = false): void {
  if (location.hash === hash) return;
  if (!replace) {
    location.hash = hash;
    return;
  }
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Goes to a page of another site. */
export const leaveTo = (url: string): void => location.assign(url);
/** The same, and the button Back does not come here again. */
export const leaveForGood = (url: string): void => location.replace(url);

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};

const snapshot = (): string => location.hash;

/** The hash route; re-renders on every hash change. */
export function useHash(): string {
  return useSyncExternalStore(subscribe, snapshot);
}

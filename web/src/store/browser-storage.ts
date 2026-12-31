import type { PersistStorage, StorageValue } from 'zustand/middleware';

/* What the browser keeps for the editor. A browser that gives no storage, or has it full, only forgets: nothing here throws. */

/** Every name the editor writes here, except the copies of shared documents and what the assistant keeps (`assist/`). */
export const KEYS = {
  assist: 'oak-assist',
  claim: 'oak-claim',
  comments: 'oak-comments',
  connect: 'oak-connect',
  doc: 'oak-doc',
  expiryFolded: 'oak-expiry-folded',
  exportChoice: 'oak-export',
  identity: 'oak-presence',
  invite: 'oak-invite',
  keptPage: 'oak-kept-page',
  newText: 'oak-new',
  recent: 'oak-recent',
  space: 'oak-space',
  sqlDialect: 'oak-sql-dialect',
  ui: 'oak-ui',
  unsent: 'oak-unsent',
} as const;

type Area = 'local' | 'tab';

const areaOf = (area: Area): Storage => (area === 'local' ? localStorage : sessionStorage);

function read(area: Area, key: string): string | undefined {
  try {
    return areaOf(area).getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

/** False when the browser did not take it. */
function write(area: Area, key: string, value: string | undefined): boolean {
  try {
    if (value === undefined) areaOf(area).removeItem(key);
    else areaOf(area).setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** What this browser remembers for every tab. */
export const readLocal = (key: string): string | undefined => read('local', key);
/** `undefined` forgets it. */
export const writeLocal = (key: string, value: string | undefined): boolean => write('local', key, value);

/** What the storage of the tab did not take: it lasts until the page goes. */
const untaken = new Map<string, string>();

/** What this tab remembers over a reload. */
export const readTab = (key: string): string | undefined => untaken.get(key) ?? read('tab', key);

/** `undefined` forgets it. False when it will not outlive the page. */
export function writeTab(key: string, value: string | undefined): boolean {
  const isTaken = write('tab', key, value);
  if (isTaken || value === undefined) untaken.delete(key);
  else untaken.set(key, value);
  return isTaken;
}

export function parsedOf(raw: string | undefined): unknown {
  try {
    return raw === undefined ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function sameFields(a: unknown, b: unknown): boolean {
  if (!isRecord(a) || !isRecord(b)) return Object.is(a, b);
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && Object.is(a[key], b[key]));
}

/** The storage of a persisted store: it writes only when a kept field changed, and not on every `set` of the store. */
export function keptFields<S>(): PersistStorage<S> {
  let last: StorageValue<S> | undefined;
  return {
    getItem(name) {
      const kept = parsedOf(readLocal(name));
      return isRecord(kept) && 'state' in kept ? (kept as unknown as StorageValue<S>) : null;
    },
    setItem(name, value) {
      if (last && last.version === value.version && sameFields(last.state, value.state)) return;
      if (writeLocal(name, JSON.stringify(value))) last = value;
    },
    removeItem(name) {
      last = undefined;
      writeLocal(name, undefined);
    },
  };
}

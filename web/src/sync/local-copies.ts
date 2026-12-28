import { forgetTalks, type Place } from '../assist/talk';

/** Each shared document keeps a copy in this browser, in the IndexedDB database `oak-<id>`. */
export const LOCAL_COPY_PREFIX = 'oak-';
/** The prefix before the product was called Oak. Such a copy may hold edits that never reached the server. */
const OLD_PREFIX = 'dk-';

export const localCopyName = (docId: string): string => `${LOCAL_COPY_PREFIX}${docId}`;

const hasIndexedDb = (): boolean => typeof indexedDB !== 'undefined';

/** The name of the old copy of the same document, when this browser still has one. */
export async function oldCopyOf(name: string): Promise<string | undefined> {
  if (!hasIndexedDb() || typeof indexedDB.databases !== 'function') return undefined;
  const old = name.replace(LOCAL_COPY_PREFIX, OLD_PREFIX);
  return (await indexedDB.databases()).some((db) => db.name === old) ? old : undefined;
}

/** Whether a conversation with the assistant is about this document: its file is called `<id>.<format>`. */
const isAbout = ({ dir, file }: Place, docId: string): boolean => dir === '' && file.replace(/\.\w+$/, '') === docId;

/** Deletes the browser copy, and the conversation with the assistant, of a document that is gone (deleted, expired, or no longer shared with this session). */
export function dropLocalCopy(docId: string): void {
  forgetTalks((talk) => isAbout(talk, docId));
  if (!hasIndexedDb()) return;
  indexedDB.deleteDatabase(localCopyName(docId));
  indexedDB.deleteDatabase(`${OLD_PREFIX}${docId}`);
}

/** The same for every document not in `keep` (the session's list plus the open one). */
export async function pruneLocalCopies(keep: Iterable<string>): Promise<void> {
  const ids = [...keep];
  forgetTalks((talk) => talk.dir === '' && !ids.some((id) => isAbout(talk, id)));
  if (!hasIndexedDb() || typeof indexedDB.databases !== 'function') return;
  const wanted = new Set(ids.flatMap((id) => [localCopyName(id), `${OLD_PREFIX}${id}`]));
  for (const { name } of await indexedDB.databases()) {
    if (name && [LOCAL_COPY_PREFIX, OLD_PREFIX].some((prefix) => name.startsWith(prefix)) && !wanted.has(name)) indexedDB.deleteDatabase(name);
  }
}

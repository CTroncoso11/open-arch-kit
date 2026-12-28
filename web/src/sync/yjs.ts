import { jsonSync, type YjsLike } from 'oak-sync';
import * as Y from 'yjs';

/** The panel's one copy of Yjs, wired into the shared JSON ↔ Yjs core. */
export const sync = jsonSync(Y as unknown as YjsLike);

/** Origin of the transactions this tab makes: undo tracks only these, and the binding does not echo them back. */
export const LOCAL_ORIGIN = Symbol('oak-local');

/** Origin of putting back what a merge dropped (a list two people created at once): undo never takes it away again. */
export const RESTORE_ORIGIN = Symbol('oak-restore-lost');

/** Origin of writing the shared text again from the diagram, when it missed changes: not an undo step either. */
export const SOURCE_ORIGIN = Symbol('oak-source');

import { useDoc, type SaveState as DocSaveState } from '../../../store/doc';
import { collabSaveView, useSync, type CollabSaveView, type SyncStatus } from '../../../sync/status';
import { collabTexts } from '../../../../../src/i18n/collab.ts';
import { isleTopTexts } from '../../../../../src/i18n/isle-top.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { useCurrentFile } from '../../../store/workspace';
import { useCollab } from '../../cloud/state';

type Tone = 'ok' | 'pending' | 'busy' | 'bad';

interface View {
  tone: Tone;
  word: string;
  title?: string;
}

const DOT: Record<Tone, string> = { ok: 'bg-ok', pending: 'bg-[#e0a100]', busy: 'bg-[#e0a100] animate-pulse', bad: 'bg-risk' };

const TEXTS = shellTexts().toolbar;

function fileView(state: DocSaveState, error: string | undefined): View {
  switch (state) {
    case 'saved':
      return { tone: 'ok', word: TEXTS.saved };
    case 'saving':
      return { tone: 'busy', word: TEXTS.saving };
    case 'dirty':
      return { tone: 'pending', word: isleTopTexts().unsaved, title: TEXTS.saveNow };
    case 'error':
      return { tone: 'bad', word: TEXTS.saveError, title: error };
  }
}

/** The connection to the sync server, in words: En línea / Sincronizando… / Conectando… / Sin conexión. */
function connectionView(status: SyncStatus, synced: boolean): View | undefined {
  const t = collabTexts().bar;
  switch (status) {
    case 'idle':
      return undefined;
    case 'connecting':
      return { tone: 'busy', word: t.connecting, title: t.connectingTitle };
    case 'offline':
      return { tone: 'bad', word: t.offline, title: t.offlineHint };
    case 'online':
      return synced ? { tone: 'ok', word: t.online, title: t.syncedTitle } : { tone: 'busy', word: t.syncing, title: t.syncingTitle };
  }
}

/** A shared document saves itself: what has not reached the server comes first, then the connection. */
function sharedView(view: CollabSaveView, connection: View | undefined, lost: boolean, short: boolean): View {
  switch (view) {
    case 'error':
      return { tone: 'bad', word: TEXTS.sendError, title: TEXTS.sendErrorTitle };
    case 'saving':
      return { tone: 'busy', word: TEXTS.sending, title: TEXTS.sendingTitle };
    case 'dirty':
      if (!lost || !connection) return { tone: 'pending', word: TEXTS.queued, title: TEXTS.queuedTitle };
      return { tone: 'bad', word: short ? connection.word : `${connection.word} · ${TEXTS.queued}`, title: `${connection.title} · ${TEXTS.queuedTitle}` };
    case 'offline':
      return { tone: 'bad', word: TEXTS.offline, title: connection?.title ?? TEXTS.offlineTitle };
    case 'saved':
      return connection && connection.tone !== 'ok' ? connection : { tone: 'ok', word: TEXTS.saved, title: TEXTS.serverHasAll };
  }
}

/** A dot and a word for what happens to the changes; `compact` leaves only the dot, unless the connection is lost. */
export function SaveState({ compact = false }: { compact?: boolean }) {
  const state = useDoc((s) => s.saveState);
  const error = useDoc((s) => s.saveError);
  const status = useSync((s) => s.status);
  const synced = useSync((s) => s.synced);
  const file = useCurrentFile();
  const collab = useCollab();
  if (!file && (!collab || status === 'idle')) return null;

  const lost = status === 'offline';
  const connection = collab ? connectionView(status, synced) : undefined;
  const { tone, word, title } = collab ? sharedView(collabSaveView(state, status), connection, lost, compact) : fileView(state, error);
  const canSave = !collab && (state === 'dirty' || state === 'error');
  const isWordShown = !compact || (collab && lost);
  const body = (
    <>
      <span aria-hidden className={`size-2 flex-none rounded-full ${DOT[tone]}`} />
      <span className={isWordShown ? 'truncate' : 'sr-only'}>
        {connection?.tone === 'ok' && <span className="sr-only">{connection.word}. </span>}
        {word}
      </span>
    </>
  );
  const shape = `flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl text-[13px] whitespace-nowrap text-muted pointer-coarse:h-11 ${isWordShown ? 'px-2.5' : 'min-w-6 px-2'}`;

  return (
    <span role="status" aria-live="polite" title={title} className="flex min-w-0">
      {canSave ? (
        <button
          type="button"
          onClick={() => void useDoc.getState().persist()}
          className={`${shape} cursor-pointer hover:bg-ink/6 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-lime pointer-coarse:min-w-11`}
        >
          {body}
        </button>
      ) : (
        <span className={shape}>{body}</span>
      )}
    </span>
  );
}

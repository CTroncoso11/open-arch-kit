import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Point } from 'oak-format/engine/model/model.js';
import { KEYS, keptFields } from './browser-storage';
import { docPlace, useDoc } from './doc';
import { isGuestName } from '../api/identity';
import { usePresence } from './presence';

/** A comment being written: where it was placed and the element under it. */
interface CommentDraft {
  at: Point;
  on?: string;
}

interface CommentsState {
  open: boolean;
  /** Only threads not resolved yet (resolved pins hidden). */
  unresolvedOnly: boolean;
  focus: string | undefined;
  draft: CommentDraft | undefined;
  /** What is written and not sent yet, by document, page and thread (`writtenKey`). */
  written: Readonly<Record<string, string>>;
  /** The name confirmed before the first comment; it renamed this tab's presence, which then signs every comment. */
  author: string | undefined;
  /** The signed-in user of a shared document: signs the comments instead of the presence name, without asking. */
  signer: string | undefined;
  /** A draft waiting for the author's name (asked once). */
  askAuthor: boolean;
  toggle: () => void;
  setOpen: (open: boolean) => void;
  setUnresolvedOnly: (on: boolean) => void;
  setFocus: (id: string | undefined) => void;
  setDraft: (draft: CommentDraft | undefined) => void;
  write: (key: string, text: string) => void;
  setAuthor: (name: string) => void;
  setSigner: (name: string | undefined) => void;
  setAskAuthor: (ask: boolean) => void;
}

export const useComments = create<CommentsState>()(
  persist(
    (set) => ({
      open: false,
      unresolvedOnly: true,
      focus: undefined,
      draft: undefined,
      written: {},
      author: undefined,
      signer: undefined,
      askAuthor: false,
      toggle: () => set((s) => ({ open: !s.open })),
      setOpen: (open) => set({ open }),
      setUnresolvedOnly: (unresolvedOnly) => set({ unresolvedOnly }),
      setFocus: (focus) => set(focus === undefined ? { focus } : { focus, open: true }),
      setDraft: (draft) => set(draft ? { draft, open: true, focus: undefined } : { draft }),
      write: (key, text) => set(({ written: { [key]: _old, ...rest } }) => ({ written: text === '' ? rest : { ...rest, [key]: text } })),
      setAuthor(name) {
        usePresence.getState().rename(name);
        set({ author: usePresence.getState().me.name, askAuthor: false });
      },
      setSigner: (signer) => set({ signer }),
      setAskAuthor: (askAuthor) => set({ askAuthor }),
    }),
    { name: KEYS.comments, storage: keptFields(), partialize: ({ author, unresolvedOnly }) => ({ author, unresolvedOnly }) },
  ),
);

/** Who signs a new comment or reply: the account in a shared document, else the name the presence chip shows. */
export function commentAuthor(): string {
  return useComments.getState().signer ?? usePresence.getState().me.name;
}

/** Places a new comment: asks to confirm the name first when it was never confirmed and no session user signs it. */
export function startComment(draft: CommentDraft): void {
  const s = useComments.getState();
  s.setDraft(draft);
  if (s.author === undefined && s.signer === undefined) s.setAskAuthor(true);
}

/** The key of a text in `written`: that of a thread, or of the new comment. The date tells a thread from a later one with the same id. */
export const writtenKey = (place: string | undefined, thread?: { id: string; at: string }): string => `${place ?? ''}\n${thread ? `${thread.id} ${thread.at}` : ''}`;

/** The new comments left half-written in other documents and pages: each one waits where it was placed. */
const parked = new Map<string, CommentDraft>();
let place = docPlace();

useDoc.subscribe((s, prev) => {
  if (s.file === prev.file && s.page === prev.page && s.loading === prev.loading) return;
  const next = docPlace();
  if (next === place) return;
  const { draft, written } = useComments.getState();
  if (place !== undefined && draft && written[writtenKey(place)]) parked.set(place, draft);
  place = next;
  const waiting = next === undefined ? undefined : parked.get(next);
  if (next !== undefined) parked.delete(next);
  useComments.setState({ draft: waiting, focus: undefined });
});

/** A name confirmed for comments before they shared the presence name stays this browser's name. */
const kept = useComments.getState().author;
if (kept !== undefined && isGuestName(usePresence.getState().me.name)) usePresence.getState().rename(kept);

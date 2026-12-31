import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { z } from 'zod';
import { errorText } from '../api/errors';
import { readKept, writeKept } from '../assist/kept';
import { KEYS, keptFields } from './browser-storage';
import type { AssistStep, Progress } from '../assist/progress';
import { SERVICE_IDS, SERVICES, type ServiceId } from '../assist/services';
import type { Connection } from '../assist/transport';
import { forgetTalks, keepTalk, moveTalks, pastOf, readTalks, samePlace, type Outcome, type Place, type Talked } from '../assist/talk';
import type { AssistResult } from '../../../src/assist/ask.ts';
import { NO_USAGE, type ImagePart, type Usage } from '../../../src/assist/chat.ts';
import { edgeKey, isRefusal, resolveRef } from '../../../src/commands/refs.ts';
import { assistApplyTexts } from '../../../src/i18n/assist-apply.ts';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { graphKind } from 'oak-format/engine/model/ops.js';
import { activePage, isPagesDoc } from 'oak-format/engine/model/pages.js';
import { joinPath } from 'oak-format/engine/model/path.js';
import { currentDoc, currentFileDoc, useDoc } from './doc';
import { type Selection, selectionParts } from './selected';
import { useSelection } from './selection';
import { useUi } from './ui';
import { useWorkspace } from './workspace';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

export const KEY_STORAGE = 'oak-assist-key';
const SETTINGS_STORAGE = KEYS.assist;

export type { AssistStep };

/** `past`: kept from another visit, only its text. */
type EntryStatus = 'pending' | 'ready' | 'error' | 'applied' | 'discarded' | 'past';

export interface AssistEntry extends Place {
  id: number;
  /** The page of a pages document that was open. */
  page?: string;
  prompt: string;
  images: readonly ImagePart[];
  /** Refs of the chosen elements, as the commands take them. */
  selection: string[];
  status: EntryStatus;
  /** The document text the request was made from. */
  before: string;
  steps: readonly AssistStep[];
  /** What the model says as it comes, and its answer at the end. */
  said: string;
  usage: Usage;
  model: string;
  result: AssistResult | undefined;
  error: string | undefined;
  /** The document text right after the answer was applied: Deshacer only undoes while the document is still that. */
  appliedText: string | undefined;
  /** What the document said right before that. */
  replacedText?: string;
  /** What the person did with a `past` one. */
  outcome?: Outcome;
}

interface AssistSettings {
  service: ServiceId;
  /** The model chosen in each service; without one, its first suggestion. */
  models: Partial<Record<ServiceId, string>>;
  /** Base URL of the service `other`. */
  baseUrl: string;
  /** Keep the keys in localStorage (this computer) instead of sessionStorage (this tab). */
  remember: boolean;
}

/** One key per service: a key only ever goes to the service it was typed for. */
type AssistKeys = Partial<Record<ServiceId, string>>;

/** The tabs of the connection dialog: a model for the editor, or an agent of the user's own. */
export type ConnectTab = 'editor' | 'agent';

interface AssistState {
  open: boolean;
  connecting: ConnectTab | undefined;
  settings: AssistSettings;
  keys: AssistKeys;
  history: AssistEntry[];
  toggle: () => void;
  setOpen: (open: boolean) => void;
  setConnecting: (tab: ConnectTab | undefined) => void;
  connect: (settings: AssistSettings, keys: AssistKeys) => void;
  /** Does nothing while another request runs. */
  ask: (prompt: string, images?: readonly ImagePart[]) => Promise<void>;
  cancel: () => void;
  /**
   * Puts the change in the open document as one undo step: at once, or after it is joined to what changed since. Ends with
   * whether the change is in the document; a notice says why it could not be joined.
   */
  apply: (id: number) => Promise<boolean>;
  /** False when the change is still in the document: something else changed after it. */
  undoApply: (id: number) => boolean;
  discard: (id: number) => void;
  /** Forgets the requests of the open document. */
  clearHistory: () => void;
  /** Forgets all of them: the person left. */
  forgetAll: () => void;
  /** The text of the document changed: undoing an applied change, or doing it again, says so in its request too. */
  follow: (text: string, previous: string) => void;
}

const KeysSchema = z.partialRecord(z.enum(SERVICE_IDS), z.string());

function readKeys(): AssistKeys {
  const keys = KeysSchema.safeParse(readKept(KEY_STORAGE));
  return keys.success ? keys.data : {};
}

const writeKeys = (keys: AssistKeys, remember: boolean): boolean => writeKept(KEY_STORAGE, Object.keys(keys).length > 0 ? keys : undefined, remember);

/** `web->api`, or the path when that name is of another connection: two of them between the same boxes, or an arrow in an id. */
function connectionRef(doc: JsonObject, index: number): string[] {
  const key = edgeKey(doc);
  const list = doc[key];
  const edge = Array.isArray(list) ? list[index] : undefined;
  if (graphKind(doc) === undefined || !isObject(edge)) return [];
  const named = `${String(edge.from)}->${String(edge.to)}`;
  const target = resolveRef(doc, named);
  return [!isRefusal(target) && target.kind === 'edge' && target.index === index ? named : joinPath(key, index)];
}

/** The chosen elements as the commands take them. `doc` is the diagram on the canvas: the open page of a pages document. */
export function selectedRefs(sel: Selection, doc: JsonObject | undefined): string[] {
  if (sel.kind === 'lane') return [sel.id];
  const { nodes, zones, shapes, edges } = selectionParts(sel);
  return [...nodes, ...zones, ...shapes, ...(doc ? edges.flatMap((index) => connectionRef(doc, index)) : [])];
}

/** The requests about one document, the oldest first. */
export const entriesOf = (history: readonly AssistEntry[], place: Place | undefined): AssistEntry[] => (place ? history.filter((e) => samePlace(e, place)) : []);

const openPlace = (): Place | undefined => {
  const { file } = useDoc.getState();
  return file === undefined ? undefined : { dir: useWorkspace.getState().dir, file };
};

/** The open document, for what a component shows. */
export function useOpenPlace(): Place | undefined {
  const file = useDoc((s) => s.file);
  const dir = useWorkspace((s) => s.dir);
  return useMemo(() => (file === undefined ? undefined : { dir, file }), [dir, file]);
}

const EMPTY = { images: [], selection: [], before: '', steps: [], said: '', usage: NO_USAGE, model: '', result: undefined, error: undefined, appliedText: undefined } satisfies Partial<AssistEntry>;

export const DEFAULT_SETTINGS: AssistSettings = { service: 'anthropic', models: {}, baseUrl: '', remember: false };

/** What a request to the chosen service needs. */
export function connectionOf({ service: id, models, baseUrl }: AssistSettings, keys: AssistKeys): Connection {
  const service = SERVICES[id];
  const url = id === 'other' ? baseUrl.trim() : service.baseUrl;
  return {
    provider: service.provider,
    model: models[id]?.trim() || (service.models[0] ?? ''),
    key: keys[id]?.trim() ?? '',
    ...(service.label ? { name: service.label } : {}),
    ...(url ? { baseUrl: url } : {}),
  };
}

/** Whether the chosen service has all it needs to answer. A service of one's own may work without a key. */
export function isReady(settings: AssistSettings, keys: AssistKeys): boolean {
  const { key, model, baseUrl } = connectionOf(settings, keys);
  return model !== '' && (settings.service === 'other' ? baseUrl !== undefined : key !== '');
}

let nextId = 1;
let controller: AbortController | undefined;
/** The entry whose change is being joined to a document that changed. */
let joining: number | undefined;

/** The document can change while the result is checked; one that never stops is told. */
const MAX_JOINS = 4;

const pastEntries = (): AssistEntry[] =>
  readTalks().flatMap(({ dir, file, asks }) =>
    asks.map(({ prompt, summary, outcome }) => ({ ...EMPTY, id: nextId++, dir, file, prompt, status: 'past', said: summary, ...(outcome ? { outcome } : {}) })),
  );

function outcomeOf({ status, result, outcome }: AssistEntry): Outcome | undefined {
  if (status === 'past') return outcome;
  if (!result?.changed) return undefined;
  return status === 'applied' || status === 'discarded' ? status : 'offered';
}

/** The requests that ended with an answer. */
const talkedOf = (entries: readonly AssistEntry[]): Talked[] =>
  entries.flatMap((e) => {
    if (e.status === 'pending' || e.status === 'error') return [];
    const outcome = outcomeOf(e);
    return [{ prompt: e.prompt, summary: e.said, ...(outcome ? { outcome } : {}) }];
  });

const isOpen = (e: AssistEntry): boolean => {
  const place = openPlace();
  return place !== undefined && samePlace(e, place);
};

const canApply = (e: AssistEntry | undefined): e is AssistEntry & { result: AssistResult } =>
  e?.result !== undefined && e.status === 'ready' && e.result.changed && e.result.errors.length === 0 && isOpen(e);

/** Everyone sees the text that the canvas shows: in a shared document, someone can be in the middle of a word. */
const showsWhole = ({ code, text }: { code: string | undefined; text: string }): boolean => code === undefined || code === text;

/** As one undo step; false when the document takes no changes. */
function writeText(text: string): boolean {
  const { text: before, setText } = useDoc.getState();
  setText(text, 'push');
  return useDoc.getState().text !== before;
}

export const useAssist = create<AssistState>()(
  persist(
    (set, get) => {
      const entry = (id: number): AssistEntry | undefined => get().history.find((e) => e.id === id);
      const patch = (id: number, change: Partial<AssistEntry>): void => {
        set((s) => ({ history: s.history.map((e) => (e.id === id ? { ...e, ...change } : e)) }));
      };
      const keep = (place: Place): void => keepTalk(place, talkedOf(entriesOf(get().history, place)), get().settings.remember);
      /** `patch` for what the next requests and the next visit have to know. */
      const settle = (id: number, change: Partial<AssistEntry>): void => {
        patch(id, change);
        const changed = entry(id);
        if (changed) keep(changed);
      };
      const settleApplied = (id: number, replacedText: string): void => settle(id, { status: 'applied', appliedText: useDoc.getState().text, replacedText });

      /** Puts the change on top of what the document says now, once the two together can be drawn. */
      const join = async (id: number): Promise<boolean> => {
        const { mergeTexts, canBeDrawn } = await import('../assist/merge');
        const texts = assistApplyTexts();
        const refuse = (why: string): false => {
          useUi.getState().notify(why, 'bad');
          return false;
        };
        for (let i = 0; i < MAX_JOINS; i++) {
          const e = entry(id);
          const { text, editFile } = useDoc.getState();
          if (!canApply(e)) return false;
          const merged = mergeTexts(e.file, e.before, e.result.text, text);
          if (!merged) return refuse(texts.doesNotFit);
          // Someone made the same change: there is no step to undo.
          if (merged.text === text) {
            settle(id, { status: 'applied', appliedText: undefined });
            return true;
          }
          const isDrawable = await canBeDrawn(e.file, merged.text);
          const now = useDoc.getState();
          if (!canApply(entry(id))) return false;
          if (now.text !== text) continue;
          if (!isDrawable) return refuse(texts.doesNotFit);
          const isWritten = showsWhole(now) ? writeText(merged.text) : editFile(() => merged.doc);
          if (isWritten) settleApplied(id, text);
          return isWritten;
        }
        return refuse(texts.stillChanging);
      };

      return {
        open: false,
        connecting: undefined,
        settings: DEFAULT_SETTINGS,
        keys: readKeys(),
        history: pastEntries(),

        toggle: () => set((s) => ({ open: !s.open })),
        setOpen: (open) => set({ open }),

        setConnecting: (connecting) => set({ connecting }),

        connect(settings, typed) {
          const keys: AssistKeys = {};
          for (const id of SERVICE_IDS) if (typed[id]?.trim()) keys[id] = typed[id].trim();
          set({ settings, keys });
          writeKeys(keys, settings.remember);
          moveTalks(settings.remember);
        },

        async ask(prompt, images = []) {
          const { text, page: open } = useDoc.getState();
          const place = openPlace();
          const trimmed = prompt.trim();
          if (!place || !trimmed || get().history.some((e) => e.status === 'pending')) return;
          const id = nextId++;
          const whole = currentFileDoc();
          const page = whole && isPagesDoc(whole) ? activePage(whole, open)?.id : undefined;
          const at = page === undefined ? {} : { page };
          const selection = selectedRefs(useSelection.getState().selection, currentDoc());
          const auth = connectionOf(get().settings, get().keys);
          const past = pastOf(talkedOf(entriesOf(get().history, place)));
          set((s) => ({ history: [...s.history, { ...EMPTY, id, ...place, ...at, prompt: trimmed, images, selection, status: 'pending', before: text, model: auth.model }] }));
          const { signal } = (controller = new AbortController());
          const onProgress = (progress: Progress): void => patch(id, progress);
          try {
            const { runAsk } = await import('../assist/run');
            signal.throwIfAborted();
            const { result, steps } = await runAsk({ file: place.file, text, ...at, prompt: trimmed, images, selection, past }, auth, { signal, onProgress });
            const isCutShort = result.end === 'stopped' || result.end === 'failed';
            const isUseful = !isCutShort || (result.changed && result.errors.length === 0);
            const error = result.end === 'failed' ? result.summary : panelTexts().assist.cancelled;
            settle(id, { steps, said: result.summary, usage: result.usage, ...(isUseful ? { status: 'ready', result } : { status: 'error', error }) });
          } catch (err) {
            settle(id, { status: 'error', error: signal.aborted ? panelTexts().assist.cancelled : errorText(err) });
          } finally {
            controller = undefined;
          }
        },

        cancel: () => controller?.abort(),

        apply(id) {
          const doc = useDoc.getState();
          const e = entry(id);
          if (!canApply(e) || joining !== undefined) return Promise.resolve(false);
          if (doc.text === e.before && showsWhole(doc)) {
            const isWritten = writeText(e.result.text);
            if (isWritten) settleApplied(id, doc.text);
            return Promise.resolve(isWritten);
          }
          joining = id;
          return join(id)
            .catch((err: unknown) => {
              useUi.getState().notify(errorText(err), 'bad');
              return false;
            })
            .finally(() => {
              joining = undefined;
            });
        },

        undoApply(id) {
          const e = entry(id);
          const doc = useDoc.getState();
          if (e?.status !== 'applied') return true;
          // The history of a shared document has no texts.
          const last = doc.past[doc.past.length - 1];
          const isLast = !last || last === e.replacedText;
          if (!isOpen(e) || doc.text !== e.appliedText || !isLast) return false;
          doc.undo();
          if (useDoc.getState().text === e.appliedText) return false;
          settle(id, { status: 'ready' });
          return true;
        },

        discard: (id) => settle(id, { status: 'discarded' }),

        clearHistory() {
          const place = openPlace();
          if (!place) return;
          set((s) => ({ history: s.history.filter((e) => e.status === 'pending' || !samePlace(e, place)) }));
          keepTalk(place, [], get().settings.remember);
        },

        forgetAll() {
          get().cancel();
          set({ history: [] });
          forgetTalks(() => true);
        },

        follow(text, previous) {
          for (const { id, status, appliedText, replacedText } of get().history) {
            if (appliedText === undefined || replacedText === undefined) continue;
            if (status === 'applied' && previous === appliedText && text === replacedText) settle(id, { status: 'ready' });
            else if (status === 'ready' && previous === replacedText && text === appliedText) settle(id, { status: 'applied' });
          }
        },
      };
    },
    { name: SETTINGS_STORAGE, storage: keptFields(), partialize: (s) => ({ settings: s.settings }) },
  ),
);

useDoc.subscribe(({ file, text }, before) => {
  if (text !== before.text && file === before.file) useAssist.getState().follow(text, before.text);
});

/** Another tab chose what is remembered: with the old choice, this one would write again what that one took away. */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', ({ key }) => {
    if (key === SETTINGS_STORAGE) void useAssist.persist.rehydrate();
  });
}

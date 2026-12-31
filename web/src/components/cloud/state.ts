import { create } from 'zustand';
import { countUse } from '../../api/analytics';
import { cloud, CloudError, type CloudDoc, type CloudUser, type DocRole, type NewDoc, type Team } from '../../api/cloud';
import { useAssist } from '../../store/assist';
import { KEYS, readLocal, readTab, writeLocal, writeTab } from '../../store/browser-storage';
import { useUi, type Notice } from '../../store/ui';
import { markUnsent, unsentDocs } from '../../store/unsent-docs';
import { dropLocalCopy, pruneLocalCopies } from '../../sync/local-copies';
import { isCollabMode, useMode, type Mode } from '../../sync/mode';
import { canManage } from '../../sync/status';
import { forgetCloudUser, freshCloudUser } from '../../sync/user';
import { errorText } from '../../api/errors';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { numbered } from '../../../../src/new-names.ts';
import { forgetPlaces } from './connectors/places';
import { docHash, HOME_HASH, navigate } from './route';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { shellTexts } from '../../../../src/i18n/shell.ts';

interface CloudState {
  /** undefined: not asked yet; null: no session. */
  user: CloudUser | null | undefined;
  docs: CloudDoc[];
  listed: boolean;
  listError: string;
  /** The document on the canvas. */
  current: CloudDoc | undefined;
  loadUser: () => Promise<void>;
  refresh: () => Promise<void>;
  setCurrent: (doc: CloudDoc | undefined) => void;
  /** Someone renamed `id`: the header and the lists follow. */
  retitle: (id: string, title: string) => void;
  /** The server changed this session's role on `id` while it was open. */
  setRole: (id: string, role: DocRole) => void;
  /** The teams the user belongs to (none for guests). */
  teams: Team[];
  /** What the lists show: a team's documents, or every document (null). */
  space: string | null;
  loadTeams: () => Promise<void>;
  setSpace: (space: string | null) => void;
}

/** How often a visible list asks the server again, in case the event stream (watchLists) missed a change. */
export const LIST_POLL_MS = 30_000;

const savedSpace = (): string | null => readLocal(KEYS.space) || null;
const saveSpace = (space: string | null): void => void writeLocal(KEYS.space, space || undefined);

/** The server forgot the session (401) or the user left: back to the login screen, with nothing of the old session left. */
export function endSession(): void {
  forgetCloudUser();
  saveSpace(null);
  useAssist.getState().forgetAll();
  useCloud.setState({ user: null, docs: [], listed: false, listError: '', current: undefined, teams: [], space: null });
  useUi.setState({ toast: undefined, notice: undefined });
}

/** Ends the session when `err` says it is gone; true when it did. */
export function endedSession(err: unknown): boolean {
  if (!(err instanceof CloudError) || err.status !== 401) return false;
  endSession();
  return true;
}

const t = collabTexts().session;

const LOGIN_FAILURES = new Map([
  ['cancelado', t.googleCancelled],
  ['vencido', t.googleExpired],
]);

/** The notice of a Google login that came back without a session, while it is shown. */
let loginFailure: Notice | undefined;

/** The user got in after all (guest, name or Google): why the Google login failed no longer matters. */
function dropLoginFailure(): void {
  if (loginFailure && useUi.getState().notice === loginFailure) useUi.getState().showNotice(undefined);
  loginFailure = undefined;
}

/** A Google login that came back without a session (`?login=<reason>`): says why once and takes the reason out of the URL. */
export function showLoginFailure(): void {
  const params = new URLSearchParams(location.search);
  const reason = params.get('login');
  if (reason === null) return;
  params.delete('login');
  const query = params.toString();
  history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
  loginFailure = { title: t.googleTitle, items: [LOGIN_FAILURES.get(reason) ?? t.googleFailed] };
  useUi.getState().showNotice(loginFailure);
}

/** A Google login that made the account (`?signup=google`): counts it once and takes it out of the URL. */
function countSignUp(): void {
  const url = new URL(location.href);
  if (!url.searchParams.has('signup')) return;
  url.searchParams.delete('signup');
  history.replaceState(history.state, '', url);
  countUse('signed_up');
}

export const useCloud = create<CloudState>()((set, get) => ({
  user: undefined,
  docs: [],
  listed: false,
  listError: '',
  current: undefined,
  teams: [],
  space: savedSpace(),

  async loadUser() {
    showLoginFailure();
    countSignUp();
    const before = get().user;
    const user = await freshCloudUser();
    set({ user });
    if (before === null && user) dropLoginFailure();
  },

  async refresh() {
    const { space } = get();
    try {
      const docs = await cloud.docs(space ?? undefined);
      if (get().space !== space) return;
      set({ docs, listed: true, listError: '' });
      const open = get().current?.id;
      if (space === null) void pruneLocalCopies([...docs.map((d) => d.id), ...(open ? [open] : []), ...unsentDocs()]);
    } catch (err) {
      if (get().space !== space || endedSession(err)) return;
      if (space !== null && err instanceof CloudError && err.status === 404) {
        void get().loadTeams();
        return get().setSpace(null);
      }
      set({ listed: true, listError: errorText(err) });
    }
  },

  async loadTeams() {
    const { user } = get();
    if (!user || user.kind === 'guest') {
      set({ teams: [] });
      if (get().space !== null) get().setSpace(null);
      return;
    }
    try {
      const teams = await cloud.teams();
      set({ teams });
      const { space } = get();
      if (space !== null && !teams.some((t) => t.id === space)) get().setSpace(null);
    } catch (err) {
      endedSession(err);
    }
  },

  setSpace(space) {
    saveSpace(space);
    set({ space, docs: [], listed: false, listError: '' });
    void get().refresh();
  },

  setCurrent(current) {
    set({ current });
  },

  retitle(id, title) {
    set((s) => ({
      current: s.current?.id === id ? { ...s.current, title } : s.current,
      docs: s.docs.map((d) => (d.id === id ? { ...d, title } : d)),
    }));
  },

  setRole(id, role) {
    set((s) => ({
      current: s.current?.id === id ? { ...s.current, role } : s.current,
      docs: s.docs.map((d) => (d.id === id ? { ...d, role } : d)),
    }));
  },
}));

let watchers = 0;
let stopWatching: (() => void) | undefined;

async function listAgain(): Promise<void> {
  const { loadTeams, refresh } = useCloud.getState();
  await loadTeams();
  await refresh();
}

/** While a list is mounted: each change the server announces lists the teams and the documents again. Returns the stop. */
export function watchLists(): () => void {
  if (watchers++ === 0) stopWatching = cloud.watchDocs(() => void listAgain());
  return () => {
    if (--watchers > 0) return;
    stopWatching?.();
    stopWatching = undefined;
  };
}

/** True in local and cloud modes (the panel talks to the collaboration server). */
export const useCollab = (): boolean => useMode((s) => isCollabMode(s.mode));

export const ROLE_LABEL: Record<DocRole, string> = { owner: t.owner, edit: t.editor, comment: t.commenter, view: t.viewer };

const DAY_MS = 86_400_000;
/** The visitor's clock may be a little behind the server's: 7 days and some minutes are still 7 days. */
const CLOCK_SLACK_MS = 3_600_000;

/** Whole days left before `expiresAt` (0 on its last day). */
export const daysLeft = (expiresAt: string, now = Date.now()): number => Math.max(0, Math.ceil((Date.parse(expiresAt) - now - CLOCK_SLACK_MS) / DAY_MS));

export function expiryLabel(expiresAt: string, now = Date.now()): string {
  const days = daysLeft(expiresAt, now);
  return days === 0 ? collabTexts().expiry.expiresToday : collabTexts().expiry.expiresIn(days);
}

export const updatedLabel = (iso: string): string => new Date(iso).toLocaleString(uiLang(), { dateStyle: 'medium', timeStyle: 'short' });

const notify = (msg: string, tone?: 'bad'): void => useUi.getState().notify(msg, tone);

/** `title`, numbered when a document of the list already has it. */
export async function freeTitle(title: string): Promise<string> {
  if (!useCloud.getState().listed) await useCloud.getState().refresh();
  return numbered(title, useCloud.getState().docs.map((d) => d.title));
}

/** Makes the document and opens it (`replace`: in the place of this address); the list catches up on its own. */
export async function createDoc(input: NewDoc, replace = false): Promise<void> {
  const { space } = useCloud.getState();
  const id = await cloud.createDoc(space ? { ...input, teamId: space } : input);
  countUse('diagram_created');
  navigate(docHash(id), replace);
  void useCloud.getState().refresh();
  notify(t.created(input.title));
}

export async function renameDoc(doc: CloudDoc, title: string): Promise<void> {
  const clean = title.trim();
  if (!clean || clean === doc.title) return;
  try {
    await cloud.renameDoc(doc.id, clean);
    const { retitle, refresh } = useCloud.getState();
    retitle(doc.id, clean);
    await refresh();
  } catch (err) {
    notify(t.renameFailed(errorText(err)), 'bad');
  }
}

/** Deletes the document on the server and its copy in this browser (the caller already asked to confirm). */
export async function deleteDoc(doc: CloudDoc): Promise<void> {
  try {
    await cloud.deleteDoc(doc.id);
    dropLocalCopy(doc.id);
    markUnsent(doc.id, false);
    if (useCloud.getState().current?.id === doc.id) navigate(HOME_HASH);
    await useCloud.getState().refresh();
    notify(t.deleted(doc.title));
  } catch (err) {
    notify(t.deleteFailed(errorText(err)), 'bad');
  }
}

/** Out of a session that the server already ended. */
export function leaveSession(): void {
  forgetPlaces();
  endSession();
  navigate(HOME_HASH);
}

export async function logout(): Promise<void> {
  try {
    await cloud.logout();
  } catch (err) {
    notify(t.logoutFailed(errorText(err)), 'bad');
    return;
  }
  leaveSession();
}

/** Google login leaves the page: remember which guest document to keep, then go. */
export function signInToKeep(docId: string): void {
  // Without that note the login would leave the document behind, with a session that ends.
  if (!writeTab(KEYS.claim, docId)) {
    writeTab(KEYS.claim, undefined);
    return notify(shellTexts().common.noStorage, 'bad');
  }
  location.assign(cloud.googleUrl);
}

/** After the Google redirect: moves the remembered guest document to the account and opens it. */
export async function finishClaim(user: CloudUser): Promise<void> {
  const id = readTab(KEYS.claim);
  if (!id || user.kind !== 'google') return;
  writeTab(KEYS.claim, undefined);
  try {
    await cloud.claimDoc(id);
    navigate(docHash(id), true);
    notify(t.saved);
  } catch (err) {
    notify(t.saveFailed(errorText(err)), 'bad');
  }
}

/** The user's role in the team, when it belongs to it. */
export const teamRole = (teams: readonly Team[], teamId: string | null | undefined): Team['role'] | undefined => (teamId ? teams.find((t) => t.id === teamId)?.role : undefined);

/** Who may delete, share or move a document: what canManage says, or an admin of its team. */
export const managesDoc = (role: DocRole | undefined, teamId: string | null | undefined, teams: readonly Team[], mode: Mode | undefined): boolean =>
  canManage(role, mode) || teamRole(teams, teamId) === 'admin';

/** Where a document is: its team's name, or «Mis diagramas». */
export const spaceName = (teams: readonly Team[], teamId: string | null): string => (teamId ? (teams.find((t) => t.id === teamId)?.name ?? t.theSpace) : collabTexts().common.myDiagrams);

/** Moves the document to the team `teamId` or out to its owner's own space (null); a refusal throws. */
export async function moveDoc(doc: CloudDoc, teamId: string | null): Promise<void> {
  await cloud.moveDoc(doc.id, teamId);
  const { teams, refresh } = useCloud.getState();
  await refresh();
  notify(teamId ? t.movedToSpace(doc.title, spaceName(teams, teamId)) : t.movedOut(doc.title));
}

/** After joining or making a team: its documents are what the lists show. */
export async function enterTeam(team: Team): Promise<void> {
  const { loadTeams, setSpace } = useCloud.getState();
  await loadTeams();
  setSpace(team.id);
}

/** The page of an agent or an app that waits for the user to sign in: Google leaves the page, and comes back to the start. */
export const rememberConnect = (hash: string): void => void writeTab(KEYS.connect, hash);

/** After the login: back to the agent or the app that waits, if any. */
export function finishConnect(): void {
  const hash = readTab(KEYS.connect);
  if (!hash) return;
  writeTab(KEYS.connect, undefined);
  navigate(hash, true);
}

/** An invite opened without a session: remembered across the login (Google leaves the page). */
export const rememberInvite = (token: string): void => void writeTab(KEYS.invite, token);

/** Joins the team of the remembered invite, if any, and shows its documents; a refusal throws. */
export async function finishInvite(user: CloudUser): Promise<void> {
  const token = readTab(KEYS.invite);
  if (!token) return;
  writeTab(KEYS.invite, undefined);
  if (user.kind === 'guest') throw new Error(t.inviteNeedsGoogle);
  const team = await cloud.joinTeam(token);
  await enterTeam(team);
  navigate(HOME_HASH, true);
  notify(t.joined(team.name));
}

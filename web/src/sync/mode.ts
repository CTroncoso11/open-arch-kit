import { create } from 'zustand';
import { cloud, type CloudConfig, type CloudMode } from '../api/cloud';

/** files: the `open-arch-kit live` file server. local / cloud: the collaborative server. */
export type Mode = 'files' | CloudMode;

interface ModeState {
  /** undefined until detectMode() answers. */
  mode: Mode | undefined;
  google: boolean;
  guestDays: number;
  /** Apps of the internet (Claude, ChatGPT) can connect to this server. */
  apps: boolean;
  /** Project of PostHog that counts the use of the online editor; undefined everywhere else. */
  analytics?: CloudConfig['analytics'];
}

const DEFAULT_GUEST_DAYS = 7;

export const useMode = create<ModeState>()(() => ({ mode: undefined, google: false, guestDays: DEFAULT_GUEST_DAYS, apps: false }));

export const isCollabMode = (mode: Mode | undefined): boolean => mode === 'local' || mode === 'cloud';

/** True when the panel talks to the collaborative server (documents live in Yjs, not in files). */
export const isCollab = (): boolean => isCollabMode(useMode.getState().mode);

/** Asks the server which mode it runs in; a missing endpoint (the file server), a network error or a bad answer mean 'files'. */
export async function detectMode(): Promise<void> {
  try {
    useMode.setState(await cloud.config());
  } catch {
    useMode.setState({ mode: 'files', google: false, guestDays: DEFAULT_GUEST_DAYS, apps: false });
  }
}

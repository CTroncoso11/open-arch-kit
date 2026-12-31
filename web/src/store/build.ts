import { create } from 'zustand';
import { z } from 'zod';
import { cloudPaths } from '../../../src/cloud-api.ts';
import { getJson } from '../api/client';
import { send } from '../api/cloud';
import { isCollabMode, useMode } from '../sync/mode';
import { useWorkspace } from './workspace';

/* The server says which build of the panel it serves. An open tab keeps the one of its first answer, and another one means that the page is old. */

const CHECK_MS = 5 * 60_000;

const BuildSchema = z.object({ build: z.string().nullish() });

export const useBuild = create<{ isOutdated: boolean }>()(() => ({ isOutdated: false }));

const servedBuild = async (isCollab: boolean): Promise<string | null | undefined> =>
  (isCollab ? BuildSchema.parse(await (await send(cloudPaths.config)).json()) : await getJson('/api/build', BuildSchema)).build;

/** Asks now, when the tab or the connection comes back and now and then: a server that starts again may be a newer one. */
export function watchBuild(): () => void {
  let own: string | undefined;
  const check = async (): Promise<void> => {
    const { mode } = useMode.getState();
    if (mode === undefined || document.visibilityState === 'hidden') return;
    try {
      const build = await servedBuild(isCollabMode(mode));
      if (!build) return;
      own ??= build;
      useBuild.setState({ isOutdated: own !== build });
    } catch {
      // Without an answer nothing is known: the next one tells.
    }
  };
  const ask = (): void => void check();
  ask();
  const timer = setInterval(ask, CHECK_MS);
  document.addEventListener('visibilitychange', ask);
  const stop = useMode.subscribe(ask);
  const stopOnline = useWorkspace.subscribe((now, before) => {
    if (now.online && !before.online) ask();
  });
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', ask);
    stop();
    stopOnline();
  };
}

import { create } from 'zustand';
import { z } from 'zod';
import { cloudPaths } from '../../../src/cloud-api.ts';
import { send } from '../api/cloud';
import { isCollabMode, useMode } from '../sync/mode';

/* The server says which build of the panel it serves. An open tab keeps the one of its first answer, and another one means that the page is old. */

const CHECK_MS = 5 * 60_000;

const ConfigSchema = z.object({ build: z.string().nullish() });

export const useBuild = create<{ isOutdated: boolean }>()(() => ({ isOutdated: false }));

/** Asks now, when the tab comes back and now and then. Only the collaborative server says its build. */
export function watchBuild(): () => void {
  let own: string | undefined;
  const check = async (): Promise<void> => {
    if (!isCollabMode(useMode.getState().mode) || document.visibilityState === 'hidden') return;
    try {
      const { build } = ConfigSchema.parse(await (await send(cloudPaths.config)).json());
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
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', ask);
    stop();
  };
}

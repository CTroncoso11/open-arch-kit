import { canSaveOnLeave, resumeAfterLeave, saveOnLeave, settleSave, useDoc } from './doc';

/**
 * Keeps the changes of the open file when the tab closes or loads again: they are sent as the page goes, and the browser
 * asks first only when that cannot keep them (autosave off, a conflict, a text that does not parse, too big, no server).
 * `isShown`: whether the file is still the one on screen, as the changes of one left on purpose are already given up.
 */
export function watchLeave(isOnline: () => boolean, isShown: (file: string) => boolean): () => void {
  const hasWork = (): boolean => {
    const { file, saveState } = useDoc.getState();
    return file !== undefined && saveState !== 'saved' && isShown(file);
  };
  const onBeforeUnload = (event: BeforeUnloadEvent): void => {
    if (!hasWork() || (isOnline() && canSaveOnLeave())) return;
    event.preventDefault();
    // Often done by the time the person answers.
    void settleSave();
  };
  const onHide = (): void => {
    if (hasWork()) saveOnLeave();
  };
  const onShow = (event: PageTransitionEvent): void => {
    if (event.persisted) void resumeAfterLeave().catch(() => undefined);
  };
  // Only while there is something to lose: some browsers keep a page with this listener out of the back/forward cache.
  let isAsking = false;
  const update = (): void => {
    const should = hasWork();
    if (should === isAsking) return;
    isAsking = should;
    if (should) window.addEventListener('beforeunload', onBeforeUnload);
    else window.removeEventListener('beforeunload', onBeforeUnload);
  };
  update();
  const stop = useDoc.subscribe(update);
  window.addEventListener('pagehide', onHide);
  window.addEventListener('pageshow', onShow);
  return () => {
    stop();
    window.removeEventListener('beforeunload', onBeforeUnload);
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('pageshow', onShow);
  };
}

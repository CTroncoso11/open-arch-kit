import { parseRoute } from '../components/cloud/route';
import { isCollab } from '../sync/mode';
import { useDoc } from './doc';
import { atPage, linkedFile, pageIn } from './page-address';

/** Whether the address is the one of the open document, and not of a screen over it or of the one that opens next. */
function isHere(file: string | undefined): file is string {
  if (file === undefined) return false;
  if (!isCollab()) return linkedFile() === file;
  const route = parseRoute(location.hash);
  return route.kind === 'doc' && file.startsWith(`${route.id}.`);
}

/** Keeps the page on the canvas and the one of the address the same, without one more step for the button Back. */
export function watchPageLink(): () => void {
  const stop = useDoc.subscribe(({ file, page }, before) => {
    if (page === before.page || file !== before.file || !isHere(file)) return;
    const hash = atPage(location.hash, page);
    if (hash !== location.hash) history.replaceState(history.state, '', hash);
  });
  const onHash = (): void => {
    const { file, page, setPage } = useDoc.getState();
    const linked = pageIn(location.hash);
    if (linked !== undefined && linked !== page && isHere(file)) setPage(linked);
  };
  window.addEventListener('hashchange', onHash);
  return () => {
    stop();
    window.removeEventListener('hashchange', onHash);
  };
}

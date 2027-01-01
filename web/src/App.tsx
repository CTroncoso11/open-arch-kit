import { lazy, Suspense, useEffect } from 'react';
import { watchPageLink } from './store/page-link';
import { isPublicRoute, parseRoute, useHash } from './components/cloud/route';
import { loadSession } from './components/cloud/session-port';
import { useCloud } from './components/cloud/state';
import { AuthorDialog } from './components/comments/AuthorDialog';
import { AgentToast } from './components/shell/AgentToast';
import { useHelpKey } from './components/shell/help-key';
import { Notice } from './components/shell/Notice';
import { HomeBar } from './components/shell/isles/HomeBar';
import { opensDiagram, useWorkbenchAhead, Workbench } from './components/shell/load-workbench';
import { Toast } from './components/shell/Toast';
import { BUSY } from './components/ui/Busy';
import { IconSprite } from './components/ui/Icon';
import { LoadWhen } from './components/ui/LoadWhen';
import { TipLayer } from './components/ui/TipLayer';
import { keepFocus } from './hooks/keep-focus';
import { useAssist } from './store/assist';
import { useAssistKey } from './hooks/useAssistKey';
import { usePanelReport } from './hooks/usePanelReport';
import { usePresenceReport } from './hooks/usePresenceReport';
import { useShortcuts } from './hooks/useShortcuts';
import { loadCodecs } from './spec/codec';
import { applyMotion, applyTheme, useUi } from './store/ui';
import { useWorkspace } from './store/workspace';
import { detectMode, isCollab, isCollabMode, useMode } from './sync/mode';

/** Yjs, the socket and the browser copy load only when the server is a collaboration one, never for `open-arch-kit live`. */
const CloudApp = lazy(() => Promise.all([import('./components/cloud/CloudApp'), loadCodecs()]).then(([m]) => ({ default: m.CloudApp })));

const CloudLayer = lazy(() => import('./components/cloud/CloudLayer').then((m) => ({ default: m.CloudLayer })));

/** Parts files mode does not need to draw the first canvas load on their own. */
const StartScreen = lazy(() => import('./components/shell/start/StartScreen').then((m) => ({ default: m.StartScreen })));
const AssistPanel = lazy(() => import('./components/assist/AssistPanel').then((m) => ({ default: m.AssistPanel })));
const ConnectDialog = lazy(() => import('./components/assist/ConnectDialog').then((m) => ({ default: m.ConnectDialog })));
const ShortcutSheet = lazy(() => Promise.all([import('./components/shell/CheatSheet'), loadCodecs()]).then(([m]) => ({ default: m.ShortcutSheet })));

function Shortcuts() {
  useHelpKey();
  return (
    <LoadWhen when={useUi((s) => s.shortcutsOpen)}>
      <ShortcutSheet />
    </LoadWhen>
  );
}

function useViewport(): void {
  useEffect(() => {
    const onResize = (): void => useUi.getState().setViewport(window.innerWidth, window.innerHeight);
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
}

/** The `open-arch-kit live` file server: the folder's files, the start screen or the open file. */
function FilesWorkspace() {
  const ready = useWorkspace((s) => s.ready);
  const home = useWorkspace((s) => s.current === undefined);
  useEffect(() => useWorkspace.getState().start(), []);
  return !ready ? BUSY : <Suspense fallback={BUSY}>{home ? <StartScreen /> : <Workbench />}</Suspense>;
}

export function App() {
  const mode = useMode((s) => s.mode);
  const collab = isCollabMode(mode);
  const fileOpen = useWorkspace((s) => s.current !== undefined);
  const docOpen = useCloud((s) => s.current !== undefined);
  const theme = useUi((s) => s.theme);
  const motion = useUi((s) => s.motion);
  const assistOpen = useAssist((s) => s.open);
  const connecting = useAssist((s) => s.connecting !== undefined);

  useEffect(() => {
    void detectMode().then(async () => {
      if (!isCollab()) return;
      if (opensDiagram(location.hash)) loadSession().catch(() => undefined);
      (await import('./components/cloud/ahead')).openAhead();
    });
  }, []);
  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => applyMotion(motion), [motion]);
  useEffect(() => {
    if (!(collab ? docOpen : fileOpen)) useUi.getState().closeFiles();
  }, [collab, docOpen, fileOpen]);
  useViewport();
  useWorkbenchAhead();
  useShortcuts();
  useEffect(() => keepFocus(document), []);
  useEffect(watchPageLink, []);
  usePanelReport();
  usePresenceReport();
  useAssistKey();

  const overDoc = isPublicRoute(parseRoute(useHash()));
  const isDocOpen = collab ? docOpen && !overDoc : fileOpen;
  return (
    <div className={`grid h-full grid-cols-[minmax(0,1fr)] ${isDocOpen ? 'grid-rows-[minmax(0,1fr)]' : 'grid-rows-[auto_minmax(0,1fr)]'}`}>
      {!isDocOpen && <HomeBar />}
      {mode === undefined ? (
        BUSY
      ) : collab ? (
        <Suspense fallback={BUSY}>
          <CloudApp
            workbench={
              <Suspense fallback={BUSY}>
                <Workbench />
              </Suspense>
            }
          />
          <CloudLayer />
        </Suspense>
      ) : (
        <FilesWorkspace />
      )}
      <Toast />
      <AgentToast />
      <Notice />
      {isDocOpen && (
        <LoadWhen when={assistOpen}>
          <AssistPanel />
        </LoadWhen>
      )}
      <LoadWhen when={connecting}>
        <ConnectDialog />
      </LoadWhen>
      <AuthorDialog />
      <Shortcuts />
      <TipLayer />
      <IconSprite />
    </div>
  );
}

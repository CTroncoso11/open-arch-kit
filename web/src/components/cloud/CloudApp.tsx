import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CloudError, type DocRole } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { useDoc } from '../../store/doc';
import { useWorkspace } from '../../store/workspace';
import { InNotices } from '../shell/isles/places';
import { dropLocalCopy } from '../../sync/local-copies';
import { closeCloudDoc, openCloudDoc, readLocalCopy } from '../../sync/session';
import { BUSY } from '../ui/Busy';
import { PackagesExplore } from '../community/Explore';
import { PackagePage } from '../community/PackagePage';
import { applyPendingPackageUse } from '../community/package-actions';
import { TryBanner } from '../community/TryBanner';
import { AccessLostBanner, FullBanner, RefusedBanner } from './AccessLostBanner';
import { loadDoc, openShareLink } from './ahead';
import { AppRequestPage } from './AppRequestPage';
import { CloudStart } from './CloudStart';
import { ConnectPage } from './ConnectPage';
import { ExpiryBanner } from './ExpiryBanner';
import { Failure, type LocalCopy } from './Failure';
import { LoginScreen } from './LoginScreen';
import { NewFromLink } from './NewFromLink';
import { forgetNewText, newTextWaits, rememberNewText } from './new-text';
import { connectHash, docHash, isPublicRoute, leaveForGood, legalUrl, NEW_HASH, navigate, parseRoute, useHash, type CloudRoute } from './route';
import { endedSession, finishClaim, finishConnect, finishInvite, rememberConnect, rememberInvite, useCloud } from './state';
import { appRequestHash } from '../../../../src/connect/contract.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';

/** The document is gone or no longer shared with this session: its browser copy goes too. */
const isGone = (err: unknown): boolean => err instanceof CloudError && (err.status === 403 || err.status === 404);

/** Reads the browser copy of a document that is gone, then deletes it. */
async function takeLocalCopy(docId: string): Promise<LocalCopy | undefined> {
  const doc = await readLocalCopy(docId);
  dropLocalCopy(docId);
  return doc && { name: collabTexts().app.copyName(docId), text: `${JSON.stringify(doc, null, 2)}\n` };
}

function GoToSite({ url }: { url: string }) {
  useEffect(() => leaveForGood(url), [url]);
  return BUSY;
}

const routeKey = (route: CloudRoute): string => {
  if (route.kind === 'doc') return route.id;
  if (route.kind === 'home' || route.kind === 'packages' || route.kind === 'legal') return '';
  if (route.kind === 'new') return route.text ?? '';
  if (route.kind === 'package') return `${route.owner}/${route.name}/${route.version ?? ''}`;
  return route.token;
};

/** Session, hash routes (#/d/<id>, #/s/<token>, #/t/<invite>, #/c/<code>, #/a/<request>, #/new/<text>, #/p, #/legal/<page>, list) and the open document of the collaboration modes. */
export function CloudApp({ workbench }: { workbench: ReactNode }) {
  const route = parseRoute(useHash());
  const routeRef = useRef(route);
  routeRef.current = route;
  const user = useCloud((s) => s.user);
  const userId = user?.id;
  const current = useCloud((s) => s.current);
  const currentId = current?.id;
  const docLoading = useDoc((s) => s.loading);
  const [failure, setFailure] = useState('');
  const [copy, setCopy] = useState<LocalCopy | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const key = routeKey(route);

  useEffect(() => useWorkspace.getState().loadVocab(), []);

  useEffect(() => {
    setFailure('');
    setCopy(undefined);
  }, [route.kind, key, attempt]);

  useEffect(() => {
    if (route.kind === 'share' || useCloud.getState().user !== undefined) return;
    let alive = true;
    useCloud
      .getState()
      .loadUser()
      .catch((err: unknown) => {
        if (alive && !isPublicRoute(route)) setFailure(errorText(err));
      });
    return () => {
      alive = false;
    };
  }, [route.kind, attempt]);

  useEffect(() => {
    if (user === null) closeCloudDoc();
  }, [user]);

  useEffect(() => {
    if (route.kind !== 'share') return;
    closeCloudDoc();
    useCloud.getState().setCurrent(undefined);
    let alive = true;
    openShareLink(key)
      .then(async ({ docId }) => {
        await useCloud.getState().loadUser();
        if (alive) navigate(docHash(docId), true);
      })
      .catch((err: unknown) => {
        if (alive) setFailure(collabTexts().app.linkFailed(errorText(err)));
      });
    return () => {
      alive = false;
    };
  }, [route.kind, key, attempt]);

  useEffect(() => {
    if (user) void finishClaim(user);
  }, [user]);

  useEffect(() => {
    if (userId) void useCloud.getState().loadTeams();
  }, [userId]);

  useEffect(() => {
    if (user) finishConnect();
    else if (route.kind === 'connect') rememberConnect(connectHash(key));
    else if (route.kind === 'app') rememberConnect(appRequestHash(key));
  }, [user, route.kind, key]);

  /** The text leaves the address at once: loading again or going back does not make a second diagram. Google comes back to the list. */
  useEffect(() => {
    if (route.kind === 'new') {
      if (route.text === undefined) return;
      rememberNewText(route.text);
      navigate(NEW_HASH, true);
    } else if (route.kind === 'home') {
      if (user && newTextWaits()) navigate(NEW_HASH, true);
    } else if (!isPublicRoute(route)) forgetNewText();
  }, [user, route.kind, key]);

  useEffect(() => {
    if (route.kind === 'invite') rememberInvite(key);
    if (!user) return;
    let alive = true;
    finishInvite(user).catch((err: unknown) => {
      if (alive && !endedSession(err)) setFailure(collabTexts().app.joinFailed(errorText(err)));
    });
    return () => {
      alive = false;
    };
  }, [user, route.kind, key, attempt]);

  useEffect(() => {
    if (!userId) return;
    if (route.kind === 'home' || route.kind === 'connect' || route.kind === 'app') {
      closeCloudDoc();
      useCloud.getState().setCurrent(undefined);
      return;
    }
    if (route.kind !== 'doc') return;
    const alreadyOpen = useCloud.getState().current?.id === key && useDoc.getState().file?.startsWith(`${key}.`) === true && !useDoc.getState().loading;
    let alive = true;
    if (!alreadyOpen) {
      void (async () => {
        try {
          const doc = await loadDoc(key);
          if (!alive) return;
          const onTitle = (title: string): void => useCloud.getState().retitle(doc.id, title);
          const onRole = (role: DocRole): void => useCloud.getState().setRole(doc.id, role);
          await openCloudDoc({ id: doc.id, title: doc.title, format: doc.format, role: doc.role, kind: doc.kind }, { onTitle, onRole });
          if (alive) useCloud.getState().setCurrent(doc);
        } catch (err) {
          if (endedSession(err)) return;
          const kept = isGone(err) ? await takeLocalCopy(key) : undefined;
          if (!alive) return;
          setCopy(kept);
          setFailure(collabTexts().app.openFailed(errorText(err)));
        }
      })();
    }
    return () => {
      alive = false;
      if (isPublicRoute(routeRef.current)) return;
      closeCloudDoc();
      useCloud.getState().setCurrent(undefined);
    };
  }, [userId, route.kind, key, attempt]);

  useEffect(() => {
    if (route.kind !== 'doc' || currentId !== key || docLoading) return;
    applyPendingPackageUse(key);
  }, [route.kind, key, currentId, docLoading]);

  if (route.kind === 'packages' || route.kind === 'package' || route.kind === 'legal') {
    return (
      <>
        {route.kind === 'packages' && <PackagesExplore />}
        {route.kind === 'package' && <PackagePage key={key} owner={route.owner} name={route.name} version={route.version} />}
        {route.kind === 'legal' && <GoToSite url={legalUrl(route.page)} />}
      </>
    );
  }

  if (failure) return <Failure message={failure} copy={copy} onRetry={() => setAttempt((n) => n + 1)} />;
  if (route.kind === 'share' || user === undefined) return BUSY;
  if (user === null) return <LoginScreen />;
  if (route.kind === 'home') return <CloudStart />;
  if (route.kind === 'new') return route.text === undefined ? <NewFromLink /> : BUSY;
  if (route.kind === 'connect') return <ConnectPage key={key} code={key} account={user.name} />;
  if (route.kind === 'app') return <AppRequestPage key={key} id={key} user={user} />;
  if (current?.id !== key) return BUSY;
  return (
    <>
      <InNotices>
        <AccessLostBanner />
        <FullBanner />
        <RefusedBanner />
        <TryBanner />
        <ExpiryBanner key={current.id} />
      </InNotices>
      {workbench}
    </>
  );
}

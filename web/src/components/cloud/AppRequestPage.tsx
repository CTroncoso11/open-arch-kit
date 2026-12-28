import { useEffect, useState } from 'react';
import { appRequestHash, type AppAnswer, type AppRequest } from '../../../../src/connect/contract.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { remoteMcpTexts } from '../../../../src/i18n/remote-mcp.ts';
import { cloud, type CloudUser } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { useMode } from '../../sync/mode';
import { Line } from '../assist/marks';
import { BUSY } from '../ui/Busy';
import { Button, buttonClass } from '../ui/Button';
import { GoogleMark } from './GoogleMark';
import { HOME_HASH, leaveTo, navigate } from './route';
import { endedSession, rememberConnect } from './state';
import { useAction } from './useAction';

function Powers({ title, items, allowed }: { title: string; items: readonly string[]; allowed: boolean }) {
  return (
    <div>
      <h2 className="font-bold">{title}</h2>
      <ul className="mt-1 flex flex-col gap-1">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2">
            <span className={`mt-0.5 shrink-0 ${allowed ? 'text-ok' : 'text-muted'}`}>
              <Line name={allowed ? 'check' : 'close'} />
            </span>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Where the person lets an app of the internet (claude.ai, ChatGPT) into the account; the answer goes back to the app. */
export function AppRequestPage({ id, user }: { id: string; user: CloudUser }) {
  const t = remoteMcpTexts().page;
  const google = useMode((s) => s.google);
  const [request, setRequest] = useState<AppRequest | undefined>(undefined);
  const [leaving, setLeaving] = useState(false);
  const { busy, error, setError, run } = useAction();
  const needsGoogle = google && user.kind === 'guest';

  useEffect(() => {
    let live = true;
    cloud.appRequest(id).then(
      (found) => live && setRequest(found),
      (err: unknown) => {
        if (live && !endedSession(err)) setError(errorText(err));
      },
    );
    return () => {
      live = false;
    };
  }, [id, setError]);

  const answer = (send: (id: string) => Promise<AppAnswer>): void =>
    void run(async () => {
      const { redirect } = await send(id);
      setLeaving(true);
      leaveTo(redirect);
    });

  if (!request && !error) return BUSY;
  return (
    <main aria-label={t.title} className="grid min-h-0 place-items-center overflow-auto bg-soft px-4 py-10">
      <section aria-labelledby="oak-app-page" className="flex w-[min(440px,100%)] flex-col gap-3 rounded-lg border border-line bg-white px-5 py-5 text-[13px] leading-normal text-ink shadow-[0_8px_24px_rgba(30,26,22,.16)]">
        <h1 id="oak-app-page" className="text-base font-bold wrap-anywhere text-navy">
          {request ? t.asks(request.app) : t.title}
        </h1>
        {request && !leaving && (
          <>
            <p className={request.site ? 'text-muted' : 'rounded-md border border-line bg-soft px-3 py-2'}>{request.site ? t.checked(request.site) : t.unchecked}</p>
            <p>
              {t.backTo} <strong className="wrap-anywhere">{request.isLocal ? t.onThisComputer(request.returnsTo) : request.returnsTo}</strong>
            </p>
            <Powers title={t.canTitle} items={t.can} allowed />
            <Powers title={t.cannotTitle} items={t.cannot} allowed={false} />
            <p className="text-xs text-muted">{t.plan}</p>
            <p className="border-t border-line pt-3 font-bold wrap-anywhere">{t.account(user.name)}</p>
            <p className="text-xs text-muted">{needsGoogle ? t.guest : t.remove}</p>
          </>
        )}
        {leaving && <p role="status">{t.leaving}</p>}
        {error && (
          <p role="alert" className="text-risk">
            {error}
          </p>
        )}
        {!leaving && (
          <div className="mt-1 flex flex-wrap justify-end gap-2">
            {request ? (
              <>
                <Button disabled={busy} onClick={() => answer(cloud.refuseApp)}>
                  {t.cancel}
                </Button>
                {needsGoogle ? (
                  <a href={cloud.googleUrl} onClick={() => rememberConnect(appRequestHash(id))} className={buttonClass('default', false, 'h-7 gap-2 px-2.5')}>
                    <GoogleMark />
                    {t.signIn}
                  </a>
                ) : (
                  <Button variant="primary" disabled={busy} onClick={() => answer(cloud.approveApp)}>
                    {busy ? t.approving : t.approve}
                  </Button>
                )}
              </>
            ) : (
              <Button onClick={() => navigate(HOME_HASH)}>{collabTexts().common.backToDiagrams}</Button>
            )}
          </div>
        )}
      </section>
    </main>
  );
}

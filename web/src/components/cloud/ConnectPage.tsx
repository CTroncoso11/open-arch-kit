import { useEffect, useState } from 'react';
import { AGENT_NAMES, type ConnectRequest } from '../../../../src/connect/contract.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { connectTexts } from '../../../../src/i18n/connect.ts';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { cloud } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { Line } from '../assist/marks';
import { Button } from '../ui/Button';
import { BUSY } from '../ui/Busy';
import { HOME_HASH, navigate } from './route';
import { endedSession } from './state';
import { useAction } from './useAction';

/** Where the user lets the agents of a terminal into the account (`open-arch-kit connect` opens it). */
export function ConnectPage({ code, account }: { code: string; account: string }) {
  const t = connectTexts().page;
  const [request, setRequest] = useState<ConnectRequest | undefined>(undefined);
  const [done, setDone] = useState(false);
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    let live = true;
    cloud.connectRequest(code).then(
      (found) => live && setRequest(found),
      (err: unknown) => {
        if (live && !endedSession(err)) setError(errorText(err));
      },
    );
    return () => {
      live = false;
    };
  }, [code, setError]);

  const approve = (): void =>
    void run(async () => {
      await cloud.approveConnect(code);
      setDone(true);
    });
  const cancel = (): void => {
    void cloud.cancelConnect(code).catch(() => undefined);
    navigate(HOME_HASH, true);
  };
  if (!request && !error) return BUSY;
  const agents = request ? new Intl.ListFormat(uiLang(), { type: 'conjunction' }).format(request.agents.map((agent) => AGENT_NAMES[agent])) : '';
  return (
    <main aria-label={t.title} className="grid min-h-0 place-items-center overflow-auto bg-soft px-4 py-10">
      <section aria-labelledby="oak-connect-page" className="flex w-[min(420px,100%)] flex-col gap-3 rounded-lg border border-line bg-white px-5 py-5 text-[13px] leading-normal text-ink shadow-[0_8px_24px_rgba(30,26,22,.16)]">
        <h1 id="oak-connect-page" className="text-base font-bold text-navy">
          {t.title}
        </h1>
        {done ? (
          <div role="status" className="flex flex-col gap-1.5">
            <p className="flex items-center gap-2 font-bold text-ok">
              <Line name="check" />
              {t.done}
            </p>
            <p>{t.doneNext}</p>
          </div>
        ) : (
          request && (
            <>
              <p>{t.asks(agents, request.computer)}</p>
              <p>{t.sameCode}</p>
              <p className="rounded-md border border-line bg-soft py-3 text-center font-mono text-xl font-bold tracking-wider text-navy">{code.toUpperCase()}</p>
              <p className="text-xs text-muted">{t.can}</p>
              <p className="text-xs text-muted">{t.account(account)}</p>
            </>
          )
        )}
        {error && (
          <p role="alert" className="text-risk">
            {error}
          </p>
        )}
        <div className="mt-1 flex justify-end gap-2">
          {done || !request ? (
            <Button onClick={() => navigate(HOME_HASH)}>{collabTexts().common.backToDiagrams}</Button>
          ) : (
            <>
              <Button disabled={busy} onClick={cancel}>
                {t.cancel}
              </Button>
              <Button variant="primary" disabled={busy} onClick={approve}>
                {busy ? t.approving : t.approve}
              </Button>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

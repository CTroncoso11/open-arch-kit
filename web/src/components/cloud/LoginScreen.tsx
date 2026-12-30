import { useEffect, useState, type FormEvent } from 'react';
import { countUse } from '../../api/analytics';
import { cloud } from '../../api/cloud';
import { cleanName, MAX_NAME } from '../../api/identity';
import { useMode } from '../../sync/mode';
import { Button, buttonClass } from '../ui/Button';
import { Field } from '../ui/Field';
import { OakLogo } from '../shell/OakLogo';
import { INPUT } from '../ui/TextInput';
import { GoogleMark } from './GoogleMark';
import { useCloud } from './state';
import { useAction } from './useAction';
import { collabTexts } from '../../../../src/i18n/collab.ts';

async function enterAsGuest(): Promise<void> {
  await cloud.loginGuest();
  countUse('guest_started');
}

/** Without a session: a name in local mode; Google (which also makes the account) or guest in the cloud. */
export function LoginScreen() {
  const mode = useMode((s) => s.mode);
  const google = useMode((s) => s.google);
  const guestDays = useMode((s) => s.guestDays);
  const [name, setName] = useState('');
  const { busy, error, run } = useAction();
  const [retry, setRetry] = useState<(() => Promise<void>) | undefined>(undefined);
  const t = collabTexts().login;

  useEffect(() => {
    countUse('login_viewed');
  }, []);

  const enter = async (login: () => Promise<void>): Promise<void> => {
    setRetry(() => login);
    await run(async () => {
      await login();
      await useCloud.getState().loadUser();
    });
  };

  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const clean = cleanName(name);
    if (clean) void enter(() => cloud.loginLocal(clean));
  };

  return (
    <main aria-label={t.label} className="grid min-h-0 place-items-center overflow-auto bg-soft px-4 py-10">
      <section aria-labelledby="loginttl" className="flex w-[min(380px,100%)] flex-col gap-3 rounded-lg border border-line bg-white px-5 pt-[18px] pb-4 shadow-[0_8px_24px_rgba(30,26,22,.16)]">
        <OakLogo className="my-1 h-11" />
        <h1 id="loginttl" className="text-[15px] font-bold text-navy">
          {t.title}
        </h1>
        {mode === 'local' ? (
          <form onSubmit={submit} className="grid grid-cols-2 gap-3">
            <Field label={t.yourName} htmlFor="loginname">
              <input id="loginname" required autoFocus autoComplete="name" maxLength={MAX_NAME} value={name} onChange={(e) => setName(e.target.value)} className={INPUT} />
            </Field>
            <Button type="submit" variant="primary" className="col-span-2" disabled={busy || !cleanName(name)}>
              {busy ? t.entering : t.submit}
            </Button>
          </form>
        ) : (
          <div className="flex flex-col gap-2">
            {google && (
              <>
                <a href={cloud.googleUrl} className={buttonClass('default', false, 'h-10 gap-2.5 px-3 text-[14px] font-bold')}>
                  <GoogleMark />
                  {t.google}
                </a>
                <p className="mb-2 text-xs text-muted">{t.firstTime}</p>
              </>
            )}
            <Button variant={google ? 'default' : 'primary'} disabled={busy} onClick={() => void enter(enterAsGuest)}>
              {busy ? t.entering : t.guest}
            </Button>
            <p className="text-xs text-muted">{t.guestNote(guestDays)}</p>
          </div>
        )}
        <div className="flex min-h-4 items-start gap-2">
          <p role="alert" className="flex-1 text-xs text-risk">
            {error}
          </p>
          {error && retry && (
            <Button disabled={busy} onClick={() => void enter(retry)}>
              {collabTexts().common.retry}
            </Button>
          )}
        </div>
      </section>
    </main>
  );
}

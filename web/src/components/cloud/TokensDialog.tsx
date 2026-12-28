import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { cloud, type ApiToken, type CreatedToken } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { useUi } from '../../store/ui';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Field } from '../ui/Field';
import { INPUT } from '../ui/TextInput';
import { ConfirmRow } from './ConfirmRow';
import { LIST, LIST_ROW, LIST_EMPTY } from './listStyles';
import { copyWithNotice } from './copy';
import { updatedLabel } from './state';
import { useAction } from './useAction';
import { collabTexts } from '../../../../src/i18n/collab.ts';

interface TokensDialogProps {
  open: boolean;
  onClose: () => void;
}

const t = collabTexts().tokens;
const common = collabTexts().common;

const usedLabel = (token: ApiToken): string => (token.lastUsedAt ? t.used(updatedLabel(token.lastUsedAt)) : t.unused);

/** Personal tokens for the connector and the MCP: create one (shown only once), list and revoke them. */
export function TokensDialog({ open, onClose }: TokensDialogProps) {
  const [name, setName] = useState('');
  const [created, setCreated] = useState<CreatedToken | undefined>(undefined);
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [revoking, setRevoking] = useState<string | undefined>(undefined);
  const { busy, error, setError, run } = useAction();

  const load = useCallback(async (): Promise<void> => {
    try {
      setTokens(await cloud.tokens());
    } catch (err) {
      setError(errorText(err));
    }
  }, [setError]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const close = (): void => {
    setCreated(undefined);
    setRevoking(undefined);
    setError('');
    onClose();
  };

  const create = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (busy) return;
    void run(async () => {
      setCreated(await cloud.createToken(name.trim()));
      setName('');
      await load();
    });
  };

  const revoke = (id: string): void => {
    void run(async () => {
      await cloud.revokeToken(id);
      setTokens((all) => all.filter((t) => t.id !== id));
      setCreated((made) => (made?.id === id ? undefined : made));
      setRevoking(undefined);
      useUi.getState().notify(t.revoked);
    });
  };

  return (
    <Dialog open={open} onClose={close} labelledBy="tokensttl" className="w-[min(460px,calc(100vw-24px))]">
      <form onSubmit={create} className="grid max-h-[calc(100dvh-48px)] grid-cols-2 gap-3 overflow-auto px-5 pt-[18px] pb-4">
        <h2 id="tokensttl" className="col-span-2 text-[15px] font-bold text-navy">
          {t.title}
        </h2>
        <div className="col-span-2 flex flex-col gap-1 text-xs leading-normal">
          <p className="text-ink">{t.help}</p>
          <p className="text-muted">
            {t.inConnector}<code className="font-mono">open-arch-kit link --token</code>{t.inMcp}<code className="font-mono">OAK_TOKEN</code>).
          </p>
        </div>
        <Field label={common.name} htmlFor="tokenname">
          <input id="tokenname" required maxLength={80} placeholder={t.namePlaceholder} value={name} onChange={(e) => setName(e.target.value)} className={INPUT} />
        </Field>
        <div className="col-span-2 flex justify-end">
          <Button type="submit" variant="primary" disabled={name.trim() === ''} aria-disabled={busy}>
            {busy ? common.creating : t.create}
          </Button>
        </div>
        {created && (
          <div className="col-span-2 flex flex-col gap-1.5">
            <p className="text-xs text-navy">{t.copyNow}</p>
            <div className="flex gap-1.5">
              <input readOnly autoFocus aria-label={t.createdToken} value={created.token} onFocus={(e) => e.currentTarget.select()} className={`${INPUT} py-1 font-mono text-xs`} />
              <Button variant="primary" onClick={() => void copyWithNotice(created.token, t.copied)}>
                {common.copy}
              </Button>
            </div>
          </div>
        )}
        <section aria-labelledby="tokenlist" className="col-span-2 flex flex-col gap-1.5">
          <h3 id="tokenlist" className="text-[10px] font-bold tracking-[.08em] text-muted uppercase">
            {t.yours}
          </h3>
          {tokens.length === 0 ? (
            <p className={LIST_EMPTY}>{t.none}</p>
          ) : (
            <ul className={LIST}>
              {tokens.map((token) => (
                <li key={token.id} className={LIST_ROW}>
                  <div className="flex items-center gap-1.5">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <b className="truncate text-xs text-navy">{token.name}</b>
                      <span className="truncate text-[11px] text-muted">{usedLabel(token)}</span>
                    </span>
                    <Button variant="danger" aria-label={t.revokeLabel(token.name)} aria-expanded={revoking === token.id} onClick={() => setRevoking(token.id)}>
                      {common.revoke}
                    </Button>
                  </div>
                  {revoking === token.id && (
                    <ConfirmRow label={common.confirmRevoke} confirm={common.yesRevoke} danger busy={busy} onCancel={() => setRevoking(undefined)} onConfirm={() => revoke(token.id)}>
                      {t.revokeQuestion(token.name)}
                    </ConfirmRow>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <p role="alert" className="col-span-2 min-h-4 text-xs text-risk">
          {error}
        </p>
        <div className="col-span-2 flex justify-end">
          <Button onClick={close}>{common.close}</Button>
        </div>
      </form>
    </Dialog>
  );
}

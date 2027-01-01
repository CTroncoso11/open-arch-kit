import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { cloud, LINK_ROLES, LinkRoleSchema, linkUrl, type CreatedLink, type LinkRole, type ShareLink } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { useDoc } from '../../store/doc';
import { atPage } from '../../store/page-address';
import { useUi } from '../../store/ui';
import { useMode } from '../../sync/mode';
import { Button } from '../ui/Button';
import { CAPTION, Field } from '../ui/Field';
import { Segmented } from '../ui/Segmented';
import { INPUT } from '../ui/TextInput';
import { ConfirmRow } from './ConfirmRow';
import { CopyBox } from './CopyBox';
import { LIST, LIST_ROW, LIST_EMPTY, TAB_BODY } from './listStyles';
import { copyWithNotice } from './copy';
import { forgetSent } from './connectors/places';
import { expiryLabel, updatedLabel, useCloud } from './state';
import { useAction } from './useAction';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { connectorsTexts } from '../../../../src/i18n/connectors.ts';

const t = collabTexts().share;
const common = collabTexts().common;
const connectors = connectorsTexts();
const LINK_ROLE_LABEL: Record<LinkRole, string> = { view: t.view, comment: t.comment, edit: t.edit };
const ROLE_OPTIONS = LINK_ROLES.map((value) => ({ value, label: LINK_ROLE_LABEL[value] }));
const DEFAULT_LINK_DAYS = '7';
const MAX_LINK_DAYS = 365;

const copyLink = (url: string): Promise<void> => copyWithNotice(url, t.linkCopied);

/** «Creado 17 dic 2026 · …x7Qa · Expira en 7 días»: enough to tell two links with the same role apart. */
function linkDetails(link: ShareLink): string {
  return [
    link.createdAt ? t.created(updatedLabel(link.createdAt)) : '',
    `…${link.token.slice(-4)}`,
    link.expiresAt ? expiryLabel(link.expiresAt) : t.noExpiry,
    link.sites?.length ? connectors.copiedFor(link.sites.map((site) => connectors.names[site]).join(', ')) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

const revokeId = (token: string): string => `revoke-${token}`;

interface LinksTabProps {
  docId: string;
  /** Tells the dialog what Escape closes inside this tab, so the question closes before the dialog. */
  registerEscape: (handler: (() => boolean) | undefined) => void;
}

/** Links to the document with a role and an optional expiry: create, copy and revoke them. */
export function LinksTab({ docId, registerEscape }: LinksTabProps) {
  const local = useMode((m) => m.mode === 'local');
  const user = useCloud((s) => s.user?.id);
  /** The one chosen here, which the links open. */
  const page = useDoc((s) => s.page);
  const [role, setRole] = useState<LinkRole>('view');
  const [days, setDays] = useState(DEFAULT_LINK_DAYS);
  const [created, setCreated] = useState<CreatedLink | undefined>(undefined);
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [listError, setListError] = useState('');
  const [revoking, setRevoking] = useState<string | undefined>(undefined);
  const { busy, error, run } = useAction();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      setLinks(await cloud.links(docId));
      setListError('');
    } catch (err) {
      setListError(errorText(err));
    }
  }, [docId]);

  useEffect(() => {
    void load();
  }, [load]);

  const closeQuestion = (token: string): void => {
    document.getElementById(revokeId(token))?.focus();
    setRevoking(undefined);
  };

  useEffect(() => {
    if (!revoking) return;
    registerEscape(() => {
      closeQuestion(revoking);
      return true;
    });
    return () => registerEscape(undefined);
  }, [revoking, registerEscape]);

  const create = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (busy) return;
    const count = Number(days);
    const expiry = days.trim() && count > 0 ? { expiresInDays: Math.min(MAX_LINK_DAYS, Math.round(count)) } : {};
    void run(async () => {
      setCreated(await cloud.createLink(docId, { role: local ? 'edit' : role, ...expiry }));
      await load();
    });
  };

  const revoke = (token: string): void => {
    void run(async () => {
      await cloud.revokeLink(docId, token);
      if (user && links.some((l) => l.token === token && l.sites)) forgetSent(user, docId);
      if (listRef.current?.contains(document.activeElement)) headingRef.current?.focus();
      setLinks((all) => all.filter((l) => l.token !== token));
      setCreated((made) => (made?.token === token ? undefined : made));
      setRevoking((open) => (open === token ? undefined : open));
      useUi.getState().notify(t.revoked);
    });
  };

  return (
    <form onSubmit={create} className={`flex flex-col ${local ? 'min-h-0 flex-1' : TAB_BODY}`}>
      <div className={`flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 py-4 ${local ? '' : 'sm:flex-row sm:gap-0 sm:overflow-hidden sm:p-0'}`}>
        <div className={`flex flex-none flex-col gap-3 ${local ? '' : 'border-line sm:w-[340px] sm:overflow-auto sm:border-r sm:px-5 sm:py-4'}`}>
        {local ? (
          <p className="text-xs leading-normal text-muted">{t.localHelp}</p>
        ) : (
          <>
            <p className="text-xs leading-normal text-muted">{t.help}</p>
            <div className="flex min-w-0 flex-col gap-1">
              <span aria-hidden className={CAPTION}>
                {t.permission}
              </span>
              <Segmented
                label={t.permission}
                options={ROLE_OPTIONS}
                value={role}
                onChange={(v) => {
                  const parsed = LinkRoleSchema.safeParse(v);
                  if (parsed.success) setRole(parsed.data);
                }}
              />
            </div>
          </>
        )}
        <div>
          <Field label={common.expiresInDays} htmlFor="sharedays">
            <input
              id="sharedays"
              type="number"
              min={1}
              max={MAX_LINK_DAYS}
              inputMode="numeric"
              placeholder={t.never}
              aria-describedby="sharedayshint"
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className={INPUT}
            />
          </Field>
          <p id="sharedayshint" className="pt-1 text-[11px] text-muted">
            {t.emptyDays}
          </p>
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="primary" aria-disabled={busy}>
            {busy ? common.creating : t.createLink}
          </Button>
        </div>
        {created && (
          <div className="flex items-end gap-1.5">
            <div className="min-w-0 flex-1">
              <CopyBox label={t.createdLink} value={atPage(created.url, page)} selectSignal={created.token} />
            </div>
            <Button variant="primary" onClick={() => void copyLink(atPage(created.url, page))}>
              {common.copy}
            </Button>
          </div>
        )}
        </div>
        <section aria-labelledby="sharelinks" className={`flex flex-none flex-col gap-1.5 ${local ? '' : 'min-w-0 sm:flex-1 sm:overflow-auto sm:px-5 sm:py-4'}`}>
          <h3 id="sharelinks" ref={headingRef} tabIndex={-1} className={`${CAPTION} outline-none`}>
            {t.activeLinks}
          </h3>
          {listError ? (
            <p role="alert" className="rounded-md border border-dashed border-[#ebbfcb] px-3 py-3 text-center text-xs text-risk">
              {t.loadFailed(listError)}
            </p>
          ) : links.length === 0 ? (
            <p className={LIST_EMPTY}>{t.noLinks}</p>
          ) : (
            <ul ref={listRef} className={LIST}>
              {links.map((link) => {
                const title = link.sites ? connectors.connectorLink : LINK_ROLE_LABEL[link.role];
                const name = title.toLowerCase();
                return (
                  <li key={link.token} className={LIST_ROW}>
                    <div className="flex items-center gap-1.5">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <b className="text-xs text-navy">{title}</b>
                        <span className="text-[11px] text-muted">{linkDetails(link)}</span>
                      </span>
                      <Button variant="ghost" aria-label={t.copyLinkFor(name)} onClick={() => void copyLink(atPage(linkUrl(link), page))}>
                        {common.copy}
                      </Button>
                      <Button id={revokeId(link.token)} variant="danger" aria-label={t.revokeLinkFor(name)} aria-expanded={revoking === link.token} onClick={() => setRevoking(link.token)}>
                        {common.revoke}
                      </Button>
                    </div>
                    {revoking === link.token && (
                      <ConfirmRow label={common.confirmRevoke} confirm={common.yesRevoke} danger busy={busy} onCancel={() => closeQuestion(link.token)} onConfirm={() => revoke(link.token)}>
                        {link.sites ? connectors.revokeQuestion : t.revokeQuestion}
                      </ConfirmRow>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      {error && (
        <p role="alert" className="flex-none border-t border-line px-5 py-2 text-xs text-risk">
          {error}
        </p>
      )}
    </form>
  );
}

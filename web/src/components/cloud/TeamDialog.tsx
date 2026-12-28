import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { cloud, TEAM_ROLES, TeamRoleSchema, type CreatedInvite, type Invite, type Member, type Team, type TeamRole } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { useUi } from '../../store/ui';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { CAPTION, Field } from '../ui/Field';
import { Segmented } from '../ui/Segmented';
import { INPUT } from '../ui/TextInput';
import { ConfirmRow } from './ConfirmRow';
import { LIST, LIST_ROW, LIST_EMPTY } from './listStyles';
import { copyWithNotice } from './copy';
import { MAX_TEAM_NAME } from './NewTeamDialog';
import { expiryLabel, updatedLabel, useCloud } from './state';
import { useAction } from './useAction';
import { collabTexts } from '../../../../src/i18n/collab.ts';

const t = collabTexts().team;
const common = collabTexts().common;

export const TEAM_ROLE_LABEL: Record<TeamRole, string> = { member: t.member, admin: t.admin };
const ROLE_OPTIONS = TEAM_ROLES.map((value) => ({ value, label: TEAM_ROLE_LABEL[value] }));
export const DEFAULT_INVITE_DAYS = '7';
export const MAX_INVITE_DAYS = 30;


type Ending = 'leave' | 'delete';

const ENDING: Record<Ending, { question: (name: string) => string; confirm: string; done: (name: string) => string }> = {
  leave: { question: t.leaveQuestion, confirm: t.leaveConfirm, done: t.left },
  delete: { question: t.deleteQuestion, confirm: t.deleteConfirm, done: t.deleted },
};

/** Rename (admin), the members and their roles, invite links (admin), leaving and deleting the team. */
function TeamPanel({ team, onClose }: { team: Team; onClose: () => void }) {
  const me = useCloud((s) => s.user?.id);
  const admin = team.role === 'admin';
  const [name, setName] = useState(team.name);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [role, setRole] = useState<TeamRole>('member');
  const [days, setDays] = useState(DEFAULT_INVITE_DAYS);
  const [created, setCreated] = useState<CreatedInvite | undefined>(undefined);
  const [removing, setRemoving] = useState<string | undefined>(undefined);
  const [revoking, setRevoking] = useState<string | undefined>(undefined);
  const [ending, setEnding] = useState<Ending | undefined>(undefined);
  const { busy, error, setError, run } = useAction();
  const createdRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      setMembers(await cloud.members(team.id));
      setInvites(admin ? await cloud.invites(team.id) : []);
    } catch (err) {
      setError(errorText(err));
    }
  }, [team.id, admin, setError]);

  useEffect(() => void load(), [load]);

  useEffect(() => {
    createdRef.current?.focus();
    createdRef.current?.select();
  }, [created]);

  const rename = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const clean = name.trim();
    if (busy || !clean || clean === team.name) return;
    void run(async () => {
      await cloud.renameTeam(team.id, clean);
      await useCloud.getState().loadTeams();
      useUi.getState().notify(t.renamed);
    });
  };

  const changeRole = (member: Member, next: TeamRole): void => {
    void run(async () => {
      await cloud.setMemberRole(team.id, member.id, next);
      if (member.id === me) await useCloud.getState().loadTeams();
      await load();
    });
  };

  const remove = (member: Member): void => {
    void run(async () => {
      await cloud.removeMember(team.id, member.id);
      setRemoving(undefined);
      await load();
      useUi.getState().notify(t.removed(member.name));
    });
  };

  const invite = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (busy) return;
    const count = Math.round(Number(days));
    void run(async () => {
      setCreated(await cloud.createInvite(team.id, { role, expiresInDays: count > 0 ? Math.min(MAX_INVITE_DAYS, count) : Number(DEFAULT_INVITE_DAYS) }));
      await load();
    });
  };

  const revoke = (id: string): void => {
    void run(async () => {
      await cloud.revokeInvite(team.id, id);
      setInvites((all) => all.filter((i) => i.id !== id));
      setCreated((made) => (made?.id === id ? undefined : made));
      setRevoking(undefined);
      useUi.getState().notify(t.inviteRevoked);
    });
  };

  const end = (kind: Ending): void => {
    void run(async () => {
      await (kind === 'leave' ? cloud.leaveTeam(team.id) : cloud.deleteTeam(team.id));
      const { loadTeams, setSpace } = useCloud.getState();
      setSpace(null);
      await loadTeams();
      useUi.getState().notify(ENDING[kind].done(team.name));
      onClose();
    });
  };

  return (
    <div className="flex max-h-[calc(100dvh-48px)] flex-col gap-3 overflow-auto px-5 pt-[18px] pb-4">
      <h2 id="teamttl" className="text-[15px] font-bold text-navy">
        {common.space(team.name)}
      </h2>
      <p className="text-xs leading-normal text-muted">{t.help}</p>
      {admin && (
        <form onSubmit={rename} className="flex items-end gap-1.5">
          <div className="grid min-w-0 flex-1 grid-cols-2">
            <Field label={common.name} htmlFor="teamname">
              <input id="teamname" required maxLength={MAX_TEAM_NAME} value={name} onChange={(e) => setName(e.target.value)} className={INPUT} />
            </Field>
          </div>
          <Button type="submit" disabled={!name.trim() || name.trim() === team.name} aria-disabled={busy}>
            {t.rename}
          </Button>
        </form>
      )}
      <section aria-labelledby="teammembers" className="flex flex-col gap-1.5">
        <h3 id="teammembers" className={CAPTION}>
          {t.members}
        </h3>
        <ul className={LIST}>
          {members.map((m) => (
            <li key={m.id} className={LIST_ROW}>
              <div className="flex items-center gap-1.5">
                <span className="flex min-w-0 flex-1 flex-col">
                  <b className="truncate text-xs text-navy">
                    {m.name}
                    {m.id === me ? t.you : ''}
                  </b>
                  <span className="truncate text-[11px] text-muted">
                    {TEAM_ROLE_LABEL[m.role]} · {t.since(updatedLabel(m.joinedAt))}
                  </span>
                </span>
                {admin && (
                  <select
                    aria-label={t.roleOf(m.name)}
                    value={m.role}
                    disabled={busy}
                    onChange={(e) => {
                      const parsed = TeamRoleSchema.safeParse(e.target.value);
                      if (parsed.success) changeRole(m, parsed.data);
                    }}
                    className={`${INPUT} list-field max-w-28 flex-none py-1 text-xs`}
                  >
                    {ROLE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                )}
                {admin && m.id !== me && (
                  <Button variant="danger" aria-label={t.removeLabel(m.name)} aria-expanded={removing === m.id} onClick={() => setRemoving(m.id)}>
                    {t.remove}
                  </Button>
                )}
              </div>
              {removing === m.id && (
                <ConfirmRow label={t.confirmRemove} confirm={t.yesRemove} danger busy={busy} onCancel={() => setRemoving(undefined)} onConfirm={() => remove(m)}>
                  {t.removeQuestion(m.name)}
                </ConfirmRow>
              )}
            </li>
          ))}
        </ul>
      </section>
      {admin && (
        <section aria-labelledby="teaminvites" className="flex flex-col gap-2">
          <h3 id="teaminvites" className={CAPTION}>
            {t.invite}
          </h3>
          <form onSubmit={invite} className="grid grid-cols-2 gap-3">
            <div className="col-span-2 flex min-w-0 flex-col gap-1 sm:col-span-1">
              <span aria-hidden className={CAPTION}>
                {t.joinsAs}
              </span>
              <Segmented
                label={t.joinsAs}
                options={ROLE_OPTIONS}
                value={role}
                onChange={(v) => {
                  const parsed = TeamRoleSchema.safeParse(v);
                  if (parsed.success) setRole(parsed.data);
                }}
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <Field label={common.expiresInDays} htmlFor="invitedays">
                <input id="invitedays" type="number" min={1} max={MAX_INVITE_DAYS} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} className={INPUT} />
              </Field>
            </div>
            <p className="col-span-2 text-[11px] text-muted sm:col-span-1">{t.googleOnly}</p>
            <div className="col-span-2 flex items-start justify-end sm:col-span-1">
              <Button type="submit" variant="primary" aria-disabled={busy}>
                {busy ? common.creating : t.createInvite}
              </Button>
            </div>
          </form>
          {created && (
            <div className="flex items-start gap-1.5">
              <textarea
                ref={createdRef}
                readOnly
                rows={2}
                aria-label={t.createdInvite}
                value={created.url}
                onFocus={(e) => e.currentTarget.select()}
                className={`${INPUT} resize-none py-1 font-mono text-xs break-all`}
              />
              <Button variant="primary" onClick={() => void copyWithNotice(created.url, t.inviteCopied)}>
                {common.copy}
              </Button>
            </div>
          )}
          {invites.length === 0 ? (
            <p className={LIST_EMPTY}>{t.noInvites}</p>
          ) : (
            <ul aria-label={t.invites} className={LIST}>
              {invites.map((i) => (
                <li key={i.id} className={LIST_ROW}>
                  <div className="flex items-center gap-1.5">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <b className="text-xs text-navy">{TEAM_ROLE_LABEL[i.role]}</b>
                      <span className="text-[11px] text-muted">
                        {t.created(updatedLabel(i.createdAt))} · {expiryLabel(i.expiresAt)}
                      </span>
                    </span>
                    <Button variant="danger" aria-label={t.revokeInviteOf(TEAM_ROLE_LABEL[i.role].toLowerCase())} aria-expanded={revoking === i.id} onClick={() => setRevoking(i.id)}>
                      {common.revoke}
                    </Button>
                  </div>
                  {revoking === i.id && (
                    <ConfirmRow label={common.confirmRevoke} confirm={common.yesRevoke} danger busy={busy} onCancel={() => setRevoking(undefined)} onConfirm={() => revoke(i.id)}>
                      {t.revokeQuestion}
                    </ConfirmRow>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <p role="alert" className="min-h-4 text-xs text-risk">
        {error}
      </p>
      {ending && (
        <ConfirmRow label={t.confirm} confirm={ENDING[ending].confirm} danger busy={busy} onCancel={() => setEnding(undefined)} onConfirm={() => end(ending)}>
          {ENDING[ending].question(team.name)}
        </ConfirmRow>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="danger" aria-expanded={ending === 'leave'} onClick={() => setEnding('leave')}>
          {t.leave}
        </Button>
        {admin && (
          <Button variant="danger" aria-expanded={ending === 'delete'} onClick={() => setEnding('delete')}>
            {t.delete}
          </Button>
        )}
        <span className="flex-1" />
        <Button onClick={onClose}>{common.close}</Button>
      </div>
    </div>
  );
}

/** The management dialog of the team `teamId`; it mounts its panel fresh each time it opens. */
export function TeamDialog({ teamId, onClose }: { teamId: string | undefined; onClose: () => void }) {
  const team = useCloud((s) => s.teams.find((t) => t.id === teamId));
  return (
    <Dialog open={team !== undefined} onClose={onClose} labelledBy="teamttl" className="w-[min(500px,calc(100vw-24px))]">
      {team && <TeamPanel key={team.id} team={team} onClose={onClose} />}
    </Dialog>
  );
}

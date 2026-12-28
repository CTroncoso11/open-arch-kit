import { useState, type FormEvent } from 'react';
import { cloud } from '../../api/cloud';
import { useUi } from '../../store/ui';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Field } from '../ui/Field';
import { INPUT } from '../ui/TextInput';
import { enterTeam } from './state';
import { useAction } from './useAction';
import { collabTexts } from '../../../../src/i18n/collab.ts';

export const MAX_TEAM_NAME = 80;

/** «Nuevo espacio»: a team where every member sees and edits its diagrams; the maker is its first admin. */
export function NewTeamDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const { busy, error, setError, run } = useAction();
  const t = collabTexts().newTeam;
  const common = collabTexts().common;

  const close = (): void => {
    setName('');
    setError('');
    onClose();
  };

  const create = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const clean = name.trim();
    if (busy || !clean) return;
    void run(async () => {
      const team = await cloud.createTeam(clean);
      await enterTeam(team);
      useUi.getState().notify(t.created(team.name));
      close();
    });
  };

  return (
    <Dialog open={open} onClose={close} labelledBy="newteamttl" className="w-[min(380px,calc(100vw-24px))]">
      <form onSubmit={create} className="grid grid-cols-2 gap-3 px-5 pt-[18px] pb-4">
        <h2 id="newteamttl" className="col-span-2 text-[15px] font-bold text-navy">
          {common.newSpace}
        </h2>
        <p className="col-span-2 text-xs leading-normal text-muted">{t.help}</p>
        <Field label={common.name} htmlFor="newteamname">
          <input id="newteamname" required maxLength={MAX_TEAM_NAME} placeholder="Acme" value={name} onChange={(e) => setName(e.target.value)} className={INPUT} />
        </Field>
        <p role="alert" className="col-span-2 min-h-4 text-xs text-risk">
          {error}
        </p>
        <div className="col-span-2 flex justify-end gap-2">
          <Button onClick={close}>{common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={!name.trim()} aria-disabled={busy}>
            {busy ? common.creating : t.submit}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

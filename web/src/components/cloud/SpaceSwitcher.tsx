import { useId, useState } from 'react';
import { IconButton } from '../ui/IconButton';
import { INPUT } from '../ui/TextInput';
import { Glyph } from '../ui/Glyph';
import { NewTeamDialog } from './NewTeamDialog';
import { useCloud } from './state';
import { TeamDialog } from './TeamDialog';
import { collabTexts } from '../../../../src/i18n/collab.ts';

const ALL = '';

/** Which space the lists show: «Mis diagramas» (all) or one team; manage the team or make a new one. Guests have no spaces. */
export function SpaceSwitcher({ inset = false }: { inset?: boolean }) {
  const id = useId();
  const kind = useCloud((s) => s.user?.kind);
  const teams = useCloud((s) => s.teams);
  const space = useCloud((s) => s.space);
  const [dialog, setDialog] = useState<'new' | 'manage' | undefined>(undefined);
  if (!kind || kind === 'guest') return null;
  const team = teams.find((t) => t.id === space);
  const close = (): void => setDialog(undefined);
  const t = collabTexts().switcher;
  const common = collabTexts().common;
  return (
    <div className={`flex items-center gap-1.5 ${inset ? 'px-2.5 pb-1.5' : ''}`}>
      <label htmlFor={id} className="sr-only">
        {t.space}
      </label>
      <select id={id} value={team?.id ?? ALL} onChange={(e) => useCloud.getState().setSpace(e.target.value || null)} className={`${INPUT} list-field py-1 font-bold text-navy`}>
        <option value={ALL}>{common.myDiagrams}</option>
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      {team && (
        <IconButton label={t.manage(team.name)} aria-haspopup="dialog" onClick={() => setDialog('manage')}>
          <Glyph name="gear" className="size-4" />
        </IconButton>
      )}
      <IconButton label={common.newSpace} aria-haspopup="dialog" onClick={() => setDialog('new')}>
        <Glyph name="add" className="size-4" />
      </IconButton>
      <NewTeamDialog open={dialog === 'new'} onClose={close} />
      <TeamDialog teamId={dialog === 'manage' ? team?.id : undefined} onClose={close} />
    </div>
  );
}

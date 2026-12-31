import { useState } from 'react';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { PACKAGE_LEVELS, packages, type PackageLevel, type PackageSummary, type PackageVersion } from '../../api/packages';
import { useUi } from '../../store/ui';
import { ConfirmRow } from '../cloud/ConfirmRow';
import { copyWithNotice } from '../cloud/copy';
import { CopyBox } from '../cloud/CopyBox';
import { navigate, PACKAGES_HASH } from '../cloud/route';
import { useCloud } from '../cloud/state';
import { useAction } from '../cloud/useAction';
import { Button } from '../ui/Button';
import { CAPTION } from '../ui/Field';
import { Select } from '../ui/Select';
import { shareLink } from './share-link';

interface OwnPackageProps {
  summary: PackageSummary;
  onChanged: (next: PackageVersion) => void;
}

/** What only who published a package can do with it: say who sees it, give its link, and take it away. */
export function OwnPackage({ summary, onChanged }: OwnPackageProps) {
  const t = communityTexts();
  const { owner, name, linkKey } = summary;
  const teams = useCloud((s) => s.teams);
  const [level, setLevel] = useState<PackageLevel>(summary.level);
  const [teamId, setTeamId] = useState('');
  const [isDeleting, setDeleting] = useState(false);
  const [isRenewing, setRenewing] = useState(false);
  const { busy, error, run } = useAction();
  const isTeam = level === 'team';
  const isReady = isTeam ? teamId !== '' : level !== summary.level;

  const save = (): void => {
    void run(async () => {
      onChanged(await packages.setLevel(owner, name, isTeam ? { level, teamId } : { level }));
      useUi.getState().notify(t.own.levelSaved(t.levels[level]), 'good');
    });
  };
  const renew = (): void => {
    void run(async () => {
      onChanged(await packages.renewKey(owner, name));
      setRenewing(false);
      useUi.getState().notify(t.own.linkRenewed, 'good');
    });
  };
  const remove = (): void => {
    void run(async () => {
      await packages.remove(owner, name);
      useUi.getState().notify(t.own.deleted(`${owner}/${name}`));
      navigate(PACKAGES_HASH);
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-1.5">
        <div className="flex min-w-32 flex-1 flex-col gap-1">
          <label htmlFor="ownlevel" className={CAPTION}>
            {t.own.level}
          </label>
          <Select
            id="ownlevel"
            value={level}
            options={PACKAGE_LEVELS.map((value) => ({ value, label: t.levels[value] }))}
            onChange={(value) => setLevel(PACKAGE_LEVELS.find((known) => known === value) ?? level)}
            className="py-1"
          />
        </div>
        {isTeam && (
          <div className="flex min-w-32 flex-1 flex-col gap-1">
            <label htmlFor="ownteam" className={CAPTION}>
              {t.publish.team}
            </label>
            <Select id="ownteam" value={teamId} blank={t.publish.teamPlaceholder} options={teams.map((team) => ({ value: team.id, label: team.name }))} onChange={setTeamId} className="py-1" />
          </div>
        )}
        <Button className="h-8 px-3" disabled={!isReady || busy} onClick={save}>
          {t.own.save}
        </Button>
      </div>
      {summary.level === 'link' && (
        <div className="flex flex-col gap-1.5">
          {linkKey !== undefined && <CopyBox label={t.own.link} value={shareLink(owner, name, undefined, linkKey)} selectSignal={undefined} />}
          <p className="text-xs leading-normal text-muted">{t.own.linkNote}</p>
          {isRenewing ? (
            <ConfirmRow label={t.own.renewLink} confirm={t.own.confirmRenew} busy={busy} onCancel={() => setRenewing(false)} onConfirm={renew}>
              {t.own.renewQuestion}
            </ConfirmRow>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {linkKey !== undefined && <Button onClick={() => void copyWithNotice(shareLink(owner, name, undefined, linkKey), t.package.shareCopied)}>{t.own.copyLink}</Button>}
              <Button onClick={() => setRenewing(true)}>{t.own.renewLink}</Button>
            </div>
          )}
        </div>
      )}
      {isDeleting ? (
        <ConfirmRow label={t.own.delete} confirm={t.own.confirmDelete} danger busy={busy} onCancel={() => setDeleting(false)} onConfirm={remove}>
          {t.own.deleteQuestion}
        </ConfirmRow>
      ) : (
        <Button variant="danger" className="self-start" onClick={() => setDeleting(true)}>
          {t.own.delete}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-xs text-risk wrap-anywhere">
          {error}
        </p>
      )}
    </div>
  );
}

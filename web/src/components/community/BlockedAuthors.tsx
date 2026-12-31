import { useEffect, useState } from 'react';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { errorText } from '../../api/errors';
import { packages, type PackageBlock } from '../../api/packages';
import { useUi } from '../../store/ui';
import { updatedLabel } from '../cloud/state';
import { useAction } from '../cloud/useAction';
import { Button } from '../ui/Button';

/** The authors that cannot publish, with the way back for each one. `turn` changes when a decision may have blocked another. */
export function BlockedAuthors({ turn }: { turn: number }) {
  const t = communityTexts().review;
  const [blocks, setBlocks] = useState<PackageBlock[]>();
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    let isHere = true;
    packages
      .blocks()
      .then((rows) => {
        if (isHere) setBlocks(rows);
      })
      .catch((err: unknown) => {
        if (isHere) setError(t.blocksFailed(errorText(err)));
      });
    return () => {
      isHere = false;
    };
  }, [turn, setError, t]);

  const unblock = (owner: string): void => {
    void run(async () => {
      await packages.unblock(owner);
      setBlocks((all) => all?.filter((block) => block.owner !== owner));
      useUi.getState().notify(t.unblocked(owner));
    });
  };

  return (
    <section aria-label={t.blocksTitle} className="flex flex-col gap-1.5">
      <h3 className="text-xs font-bold text-navy">{t.blocksTitle}</h3>
      {blocks?.length === 0 && <p className="text-xs text-muted">{t.noBlocks}</p>}
      {blocks !== undefined && blocks.length > 0 && (
        <ul className="flex flex-col rounded-md border border-line bg-white">
          {blocks.map(({ owner, reason, createdAt }) => (
            <li key={owner} className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-xs last:border-b-0">
              <span className="font-mono font-bold text-navy wrap-anywhere">{owner}</span>
              <span className="min-w-32 flex-1 leading-normal text-muted wrap-anywhere">
                {reason === '' ? '' : `${reason} · `}
                {updatedLabel(createdAt)}
              </span>
              <Button disabled={busy} aria-label={t.unblockLabel(owner)} onClick={() => unblock(owner)}>
                {t.unblock}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-xs text-risk">
          {error}
        </p>
      )}
    </section>
  );
}

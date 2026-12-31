import { useEffect, useState } from 'react';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import { errorText } from '../../api/errors';
import { packages, type PackageSummary } from '../../api/packages';
import { useUi } from '../../store/ui';
import { Button } from '../ui/Button';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { pkgHash } from '../cloud/route';
import { OfficialMark, TAG } from './look';
import { loadPackageCopy } from './preview-cache';
import { PackagePreview } from './PackagePreview';
import { useInSight } from '../../hooks/useInSight';

/** A package of the list: its preview draws only once the card is in sight, and moves only then and with full motion. */
export function PackageCard({ item, onRemoved }: { item: PackageSummary; onRemoved: () => void }) {
  const t = communityTexts();
  const { ref, seen, playing } = useInSight<HTMLLIElement>();
  const [copy, setCopy] = useState<PackageCopy>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!seen || !item.available) return;
    let alive = true;
    setFailed(false);
    loadPackageCopy(item.owner, item.name, item.version).then(
      (found) => alive && setCopy(found),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [seen, item.available, item.owner, item.name, item.version]);

  if (!item.available) {
    const remove = (): void => {
      packages.unfavourite(item.owner, item.name).then(onRemoved, (err: unknown) => useUi.getState().notify(errorText(err), 'bad'));
    };
    return (
      <li className="flex min-w-0 flex-col rounded-md border border-line bg-white">
        <div className="grid aspect-[16/10] w-full place-items-center border-b border-line bg-soft px-3 text-center text-xs text-muted">{t.card.unavailable}</div>
        <div className="flex flex-col gap-1 px-3 py-2.5">
          <b className="truncate text-navy" title={`${item.owner}/${item.name}`}>
            {item.owner}/{item.name}
          </b>
          <Button className="self-start" onClick={remove}>
            {t.card.removeFavourite}
          </Button>
        </div>
      </li>
    );
  }

  return (
    <li ref={ref} className="flex min-w-0 flex-col rounded-md border border-line bg-white transition-colors hover:border-steel">
      <a href={pkgHash(item.owner, item.name)} className="flex min-w-0 flex-1 flex-col rounded-md focus-visible:outline-2 focus-visible:outline-brand">
        <div className="relative aspect-[16/10] w-full overflow-hidden rounded-t-[5px] border-b border-line bg-canvas">
          {!seen ? (
            <div aria-hidden className="size-full animate-pulse bg-soft" />
          ) : copy ? (
            <PackagePreview copy={copy} name={`${item.owner}/${item.name}`} animated={playing} className="absolute inset-0" />
          ) : (
            <div className="grid size-full place-items-center px-3 text-center text-[11px] text-muted">{failed ? t.card.previewFailed : t.preview.loading}</div>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-1 px-3 pt-2 pb-3">
          <span className="flex items-start gap-1.5">
            <b className="line-clamp-2 min-w-0 flex-1 text-navy wrap-anywhere" title={item.title}>
              {item.title}
            </b>
            {item.official && <OfficialMark />}
          </span>
          {!item.official && <p className="truncate text-xs text-muted">{t.card.by(item.author)}</p>}
          <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted">
            <span>{t.card.likes(item.likes)}</span>
            <span aria-hidden>·</span>
            <span>{t.card.version(item.version)}</span>
          </p>
          {item.kinds.length > 0 && (
            <ul aria-label={t.card.kindsLabel} className="mt-0.5 flex flex-wrap gap-1">
              {item.kinds.map((kind) => (
                <li key={kind} className={`${TAG} bg-soft`}>
                  {t.kinds[kind]}
                </li>
              ))}
            </ul>
          )}
        </div>
      </a>
    </li>
  );
}

import { useEffect, useState } from 'react';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { useDark } from '../../store/ui';
import { renderPackagePreview } from './preview-render';

interface PackagePreviewProps {
  copy: PackageCopy | undefined;
  /** `owner/name` of the package; its metadata may come from the copy. */
  name: string;
  animated: boolean;
  /** Read by a screen reader; without it the preview is decoration. */
  label?: string;
  className?: string;
}

/** A diagram drawn in the browser from a package copy, with the package's own styles, effects, icons or templates. */
export function PackagePreview({ copy, name, animated, label, className = '' }: PackagePreviewProps) {
  const t = communityTexts();
  const [state, setState] = useState<{ key: string; src?: string }>({ key: '' });
  const dark = useDark();
  const key = `${name}\u0000${animated ? 'move' : 'still'}\u0000${dark ? 'dark' : 'light'}\u0000${JSON.stringify(copy ?? null)}`;
  useEffect(() => {
    if (!copy) return;
    const abort = new AbortController();
    renderPackagePreview(copy, name, { animated, dark }, abort.signal).then(
      (src) => !abort.signal.aborted && setState({ key, src }),
      () => !abort.signal.aborted && setState({ key }),
    );
    return () => abort.abort();
  }, [key]);

  const ready = state.key === key;
  const content = !copy ? (
    <span className="text-[11px] text-muted">{t.preview.loading}</span>
  ) : !ready ? (
    <span aria-hidden className="size-16 animate-pulse rounded-lg bg-ink/6" />
  ) : state.src === undefined ? (
    <span className="px-2 text-center text-[11px] text-muted">{t.card.previewFailed}</span>
  ) : (
    <img src={state.src} alt="" className="size-full min-h-0 object-contain p-[3%]" />
  );

  return (
    <div
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      aria-busy={copy !== undefined && !ready}
      className={`grid size-full grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden bg-canvas ${className}`}
    >
      {content}
    </div>
  );
}

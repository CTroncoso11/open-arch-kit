import type { ReactNode } from 'react';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { cloud } from '../../api/cloud';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { useMode } from '../../sync/mode';
import { useCloud } from '../cloud/state';

const LINK = 'inline-flex max-w-full items-center rounded-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand pointer-coarse:min-h-11';
/** A link to another place of the community, as high as a finger on touch screens. */
export const TEXT_LINK = `${LINK} text-brand-dark underline`;
/** The link of the page that is open. */
export const TEXT_LINK_HERE = `${LINK} text-navy`;

export const EMPTY_BOX = 'rounded-md border border-dashed border-line px-4 py-8 text-center text-xs leading-normal text-muted wrap-anywhere';
export const TAG = 'rounded-full px-1.5 py-0.5 text-[10px] font-bold text-muted';

/** The scrolling page under the bar of the start screens. */
export function CommunityMain({ label, children }: { label: string; children: ReactNode }) {
  return (
    <main aria-label={label} className="min-h-0 overflow-auto bg-soft">
      <div className="mx-auto flex max-w-[1080px] flex-col gap-5 px-4 py-6 sm:px-8 sm:py-10">{children}</div>
    </main>
  );
}

export function OfficialMark() {
  return <span className="flex-none rounded-full border border-steel px-1.5 py-px text-[10px] leading-[14px] font-bold text-blue">{communityTexts().card.official}</span>;
}

/** Why something needs an account, with the way in for who has no session: a guest signs in from the menu of the account, which keeps the diagrams. */
export function NeedsAccount({ id, children }: { id?: string; children: string }) {
  const isOut = useCloud((s) => s.user === null);
  const google = useMode((s) => s.google);
  return (
    <div className="flex flex-wrap items-center gap-x-3 text-xs leading-normal text-muted">
      <p id={id} role="note">
        {children}
      </p>
      {isOut && google && (
        <a href={cloud.googleUrl} className={TEXT_LINK}>
          {collabTexts().login.google}
        </a>
      )}
    </div>
  );
}

/** The name of a licence as people read it: the standard ones have their own. */
export const licenceName = (licence: string): string => (licence === 'all-rights-reserved' ? communityTexts().reserved : licence);

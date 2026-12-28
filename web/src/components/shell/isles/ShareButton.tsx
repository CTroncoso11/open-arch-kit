import { lazy, Suspense, useEffect } from 'react';
import { cloud } from '../../../api/cloud';
import { usePopup } from '../../../store/popup';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import { placesOf, rememberNotion, usePlaces } from '../../cloud/connectors/places';
import { useCloud } from '../../cloud/state';
import { Glyph } from '../../ui/Glyph';
import { ActionButton, emberClass } from '../../ui/Isle';
import { useActions } from '../actions/catalog';
import { useQuickSites } from './useQuickSites';

const QuickSend = lazy(() => import('../../cloud/connectors/QuickSend').then((m) => ({ default: m.QuickSend })));

/** Who was already asked for their Notion since the page loaded: once is enough, the panel tells the changes. */
let askedFor = '';

/** The person may have connected Notion in another browser. */
function useKnownNotion(user: string | undefined): void {
  const known = usePlaces((s) => user !== undefined && placesOf(s.places, user).notion);
  useEffect(() => {
    if (user === undefined || known || askedFor === user) return;
    askedFor = user;
    cloud.connections().then(
      (all) => rememberNotion(user, all.some((item) => item.provider === 'notion' && item.connected)),
      () => undefined,
    );
  }, [user, known]);
}

/** «Compartir», with the places that the person already uses in a menu beside it. */
export function ShareButton({ named }: { named: boolean }) {
  const { share } = useActions();
  const user = useCloud((s) => s.user);
  const doc = useCloud((s) => s.current);
  const { account, places, sites } = useQuickSites();
  const { open, close, toggle, root } = usePopup('send');
  useKnownNotion(account);
  if (share.hidden) return null;

  const hasPlaces = sites.length > 0;
  const { send } = islesTexts().popups;

  return (
    <div ref={root} className="flex flex-none gap-0.5">
      <ActionButton
        action={share}
        ember
        named={named}
        aria-haspopup="dialog"
        aria-pressed={undefined}
        data-tip={share.why ? undefined : share.name}
        title={share.why}
        className={hasPlaces ? 'min-[352px]:rounded-r-[4px]!' : ''}
      />
      {/* The smallest phones have no room for it beside the name of the document. */}
      {hasPlaces && (
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={send}
          data-tip={share.why ? undefined : send}
          title={share.why}
          disabled={share.disabled}
          onClick={toggle}
          className={emberClass('rounded-l-[4px]! px-1! pointer-fine:min-w-8! max-[352px]:hidden')}
        >
          <Glyph name="chevron" className={`size-4 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
        </button>
      )}
      {open && hasPlaces && user && doc && (
        <Suspense fallback={null}>
          <QuickSend sites={sites} places={places} user={user.id} docId={doc.id} title={doc.title} onClose={close} />
        </Suspense>
      )}
    </div>
  );
}

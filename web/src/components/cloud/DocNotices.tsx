import { TryBanner } from '../community/TryBanner';
import { InNotices } from '../shell/isles/places';
import { AccessLostBanner, FullBanner, RefusedBanner, TooBigBanner } from './AccessLostBanner';
import { ExpiryBanner } from './ExpiryBanner';

/** What there is to say of the open shared document. */
export function DocNotices({ docId }: { docId: string }) {
  return (
    <InNotices>
      <AccessLostBanner />
      <FullBanner />
      <TooBigBanner />
      <RefusedBanner />
      <TryBanner />
      <ExpiryBanner key={docId} />
    </InNotices>
  );
}

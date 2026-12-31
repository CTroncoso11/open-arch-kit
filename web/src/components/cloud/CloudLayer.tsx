import { lazy } from 'react';
import { LoadWhen } from '../ui/LoadWhen';
import { CloudDialogs } from './CloudBar';
import { useCloud } from './state';

const ProposalBanner = lazy(() => import('./ProposalBanner').then((m) => ({ default: m.ProposalBanner })));

/** The dialogs of the collaboration modes, over the list of diagrams and over the open one. */
export function CloudLayer() {
  const isDocOpen = useCloud((s) => s.current !== undefined);
  return (
    <>
      <CloudDialogs />
      <LoadWhen when={isDocOpen}>
        <ProposalBanner />
      </LoadWhen>
    </>
  );
}

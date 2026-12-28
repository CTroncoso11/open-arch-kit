import { CloudDialogs } from './CloudBar';
import { ProposalBanner } from './ProposalBanner';

/** The dialogs of the collaboration modes, over the list of diagrams and over the open one. */
export function CloudLayer() {
  return (
    <>
      <CloudDialogs />
      <ProposalBanner />
    </>
  );
}

import { useMode } from '../../../sync/mode';
import { placesOf, usePlaces, type Places } from '../../cloud/connectors/places';
import { takesLink, type SiteId } from '../../cloud/connectors/sites';
import { useDocAccess } from '../../cloud/doc-actions';
import { useCloud } from '../../cloud/state';

const MAX_PLACES = 4;

export interface QuickSites {
  /** Who can take the open document somewhere with their own account; undefined for a guest, or without a server for it. */
  account: string | undefined;
  places: Places;
  /** The places to offer beside «Compartir»: the ones the person already uses, the last one first. */
  sites: readonly SiteId[];
}

export function useQuickSites(): QuickSites {
  const isShared = useMode((m) => m.mode !== 'local');
  const { canShare } = useDocAccess();
  const user = useCloud((s) => s.user);
  const stored = usePlaces((s) => s.places);
  const places = placesOf(stored, user?.id ?? '');
  if (!isShared || !canShare || !user) return { account: undefined, places, sites: [] };

  // A guest cannot make the link.
  if (user.kind === 'guest') return { account: undefined, places, sites: places.used.filter((site) => !takesLink(site)) };
  const { used, notion } = places;
  const sites = notion && !used.includes('notion') ? [...used.slice(0, MAX_PLACES - 1), 'notion' as const] : used.slice(0, MAX_PLACES);
  return { account: user.id, places, sites };
}

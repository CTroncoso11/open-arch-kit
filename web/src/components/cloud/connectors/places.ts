import { z } from 'zod';
import { create } from 'zustand';
import { browserStorage } from '../../../api/identity';
import { SITES, type SiteId } from './sites';

const PageSchema = z.object({ id: z.string(), title: z.string(), icon: z.string().nullable(), url: z.string().nullable() });
type Page = z.infer<typeof PageSchema>;

const PlacesSchema = z.object({
  /** Whose places these are: another person in the same browser starts with none. */
  user: z.string(),
  /** The last one used first. */
  used: z.array(z.string()).transform((ids) => SITES.map((site) => site.id).filter((id) => ids.includes(id)).sort((a, b) => ids.indexOf(a) - ids.indexOf(b))),
  /** Their Notion is connected, as far as this browser knows. */
  notion: z.boolean(),
  /** The last page of Notion that got a diagram. */
  page: PageSchema.optional(),
  /** The page that got each document. */
  sent: z.record(z.string(), PageSchema),
});
export type Places = z.infer<typeof PlacesSchema>;

const KEY = 'oak-places';
const MAX_SENT = 50;
const nobody = (user = ''): Places => ({ user, used: [], notion: false, sent: {} });

function load(): Places {
  try {
    return PlacesSchema.parse(JSON.parse(browserStorage()?.getItem(KEY) ?? 'null'));
  } catch {
    return nobody();
  }
}

interface PlacesState {
  places: Places;
  /** A diagram is on its way to Notion from the quick actions. */
  sending: boolean;
}

/** Where the person takes their diagrams, remembered in this browser to offer it in one click. */
export const usePlaces = create<PlacesState>()(() => ({ places: load(), sending: false }));

export const placesOf = (places: Places, user: string): Places => (places.user === user ? places : nobody(user));

function change(user: string, edit: (places: Places) => Partial<Places>): void {
  const before = placesOf(usePlaces.getState().places, user);
  const places = { ...before, ...edit(before) };
  usePlaces.setState({ places });
  try {
    browserStorage()?.setItem(KEY, JSON.stringify(places));
  } catch {
    return;
  }
}

const withFirst = (used: readonly SiteId[], site: SiteId): SiteId[] => [site, ...used.filter((id) => id !== site)];

export const rememberPlace = (user: string, site: SiteId): void => change(user, ({ used }) => ({ used: withFirst(used, site) }));

export function rememberNotion(user: string, connected: boolean): void {
  if (placesOf(usePlaces.getState().places, user).notion !== connected) change(user, () => ({ notion: connected }));
}

export const rememberSent = (user: string, docId: string, page: Page): void =>
  change(user, ({ used, sent: { [docId]: _, ...others } }) => ({
    used: withFirst(used, 'notion'),
    notion: true,
    page,
    sent: Object.fromEntries([...Object.entries(others), [docId, page]].slice(-MAX_SENT)),
  }));

/** The link of the document is gone: what was sent no longer shows. */
export const forgetSent = (user: string, docId: string): void => change(user, ({ sent: { [docId]: _, ...sent } }) => ({ sent }));

export function forgetPlaces(): void {
  usePlaces.setState({ places: nobody() });
  try {
    browserStorage()?.removeItem(KEY);
  } catch {
    return;
  }
}

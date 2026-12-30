import { useMode } from '../sync/mode';

export type UsageEvent = 'login_viewed' | 'guest_started' | 'signed_up' | 'diagram_created';

/** PostHog changes this id for a code of the day: no cookie, nothing kept in the browser and no profile. */
const COOKIELESS_ID = '$posthog_cookieless';

/**
 * Tells PostHog that something happened, only when the server gave a project (the online editor; never a copy on somebody's machine).
 * It uses no library on purpose: an address of the editor can carry the token of a shared link and the page shows
 * private diagrams, so only what is written here leaves the browser.
 */
export function countUse(event: UsageEvent): void {
  const { analytics } = useMode.getState();
  if (!analytics) return;
  const properties = {
    $cookieless_mode: true,
    $process_person_profile: false,
    $host: location.host,
    $current_url: `${location.origin}/`,
    $pathname: '/',
    $raw_user_agent: navigator.userAgent,
  };
  void fetch(`${analytics.host}/i/v0/e/`, {
    method: 'POST',
    keepalive: true,
    credentials: 'omit',
    referrerPolicy: 'origin',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify({ api_key: analytics.key, event, distinct_id: COOKIELESS_ID, timestamp: new Date().toISOString(), properties }),
  }).catch(() => undefined);
}

import type { LocalPresence } from './presence';

type Reporter = (body: LocalPresence) => void;

let reporter: Reporter | undefined;

/** The open shared document's awareness writer; the session sets it while a document is open. */
export function setPresenceReporter(next: Reporter | undefined): void {
  reporter = next;
}

/** Publishes this tab's pointer, selection and page to the people in the open document (nothing when none is open). */
export function reportPresence(body: LocalPresence): void {
  reporter?.(body);
}

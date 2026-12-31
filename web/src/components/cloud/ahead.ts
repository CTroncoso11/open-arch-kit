import { cloud, type CloudDoc, type OpenedLink } from '../../api/cloud';
import { askUserAhead } from '../../sync/user';
import { parseRoute } from './route';
import { loadSession } from './session-port';

interface Asked<T> {
  key: string;
  answer: Promise<T>;
}

let doc: Asked<CloudDoc> | undefined;
let link: Asked<OpenedLink> | undefined;

function ask<T>(key: string, answer: Promise<T>): Asked<T> {
  answer.catch(() => undefined);
  return { key, answer };
}

function docAhead(id: string): void {
  const asked = ask(id, cloud.doc(id));
  doc = asked;
  void loadSession().then(
    ({ AHEAD_MS, connectAhead }) => {
      setTimeout(() => {
        if (doc === asked) doc = undefined;
      }, AHEAD_MS);
      connectAhead(id);
    },
    () => undefined,
  );
}

/**
 * Asks at once, and at the same time, for all that opening the document or share link of `hash` needs, while the
 * screens load: each trip to the server costs as much as drawing the diagram, and one after the other they add up.
 */
export function openAhead(hash = location.hash): void {
  const route = parseRoute(hash);
  if (route.kind !== 'share') askUserAhead();
  if (route.kind === 'doc') docAhead(route.id);
  if (route.kind !== 'share') return;
  link = ask(
    route.token,
    cloud.openLink(route.token).then((opened) => {
      askUserAhead();
      docAhead(opened.docId);
      return opened;
    }),
  );
}

/** The document, from the answer asked ahead when there is one; one that failed (no session yet) is asked again. */
export function loadDoc(id: string): Promise<CloudDoc> {
  const asked = doc?.key === id ? doc : undefined;
  doc = undefined;
  return asked ? asked.answer.catch(() => cloud.doc(id)) : cloud.doc(id);
}

export function openShareLink(token: string): Promise<OpenedLink> {
  const asked = link?.key === token ? link : undefined;
  link = undefined;
  return asked ? asked.answer.catch(() => cloud.openLink(token)) : cloud.openLink(token);
}

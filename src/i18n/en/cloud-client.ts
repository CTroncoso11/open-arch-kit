import type { cloudClientEs } from '../es/cloud-client.js';

export const cloudClientEn: typeof cloudClientEs = {
  cannotConnect: (url, reason) => `Could not connect to ${url}: ${reason}`,
  notSent: (id, seconds) => `The server did not send the document ${id} in ${seconds} s.`,
  notConfirmed: (id, seconds) => `The server did not confirm the changes of the document ${id} in ${seconds} s.`,
  notStored: (id, seconds) => `The server could not store the changes of the document ${id} in ${seconds} s.`,
  noPermission: (id, reason) => `No permission for the document ${id}: ${reason}`,
  lost: (id) => `The connection with the document ${id} was closed.`,
  left: (id) => `Connection with the document ${id} closed.`,
  loginRefused: (url, status, reason) => `Could not sign in to ${url} (HTTP ${status})${reason}.`,
  needsToken: 'The cloud needs a personal token (--token or OAK_TOKEN).',
  noCookie: (url, cookie) => `${url} did not return the session cookie ${cookie}.`,
  noAnswer: (url, seconds) => `${url} did not answer in ${seconds} s.`,
  limited: (seconds) => `The server limited the requests: waiting ${seconds} s before going on.`,
  refused: (method, path, status, reason) => `${method} /${path}: the server answered HTTP ${status}${reason}.`,
};

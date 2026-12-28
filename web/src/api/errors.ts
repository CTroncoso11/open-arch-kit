import { panelTexts } from 'oak-format/engine/i18n/panel.js';
export const NETWORK_ERROR = panelTexts().api.network;

/** fetch rejects with a TypeError whose text depends on the browser («Failed to fetch», «Load failed», «NetworkError…»). */
const isNetworkError = (err: unknown): boolean => err instanceof TypeError && /fetch|network|load failed/i.test(err.message);

/** What to tell the user about `err`: the server's message, or ours when the server could not be reached. */
export function errorText(err: unknown): string {
  if (isNetworkError(err)) return NETWORK_ERROR;
  return err instanceof Error ? err.message : String(err);
}

import { CLOUD_BASE, LinkContentSchema, linkContentPath, type LinkContent } from '../../../src/link-content.ts';

export type Loaded = { kind: 'ready'; content: LinkContent } | { kind: 'gone' | 'busy' | 'noText' | 'failed' };

/** A frame inside another page has no reload button, so a server that never answers must end in a message. */
const PATIENCE_MS = 30_000;

/** Reads the .oak text that the page draws, without cookies or credentials. */
export async function loadContent(token: string, fetcher: typeof fetch = fetch): Promise<Loaded> {
  const url = `${CLOUD_BASE}${linkContentPath(token)}`;
  try {
    const res = await fetcher(url, { credentials: 'omit', cache: 'no-cache', signal: AbortSignal.timeout(PATIENCE_MS) });
    if (res.status === 404 || res.status === 410) return { kind: 'gone' };
    if (res.status === 429) return { kind: 'busy' };
    if (res.status === 409) return { kind: 'noText' };
    if (!res.ok) return { kind: 'failed' };
    const parsed = LinkContentSchema.safeParse(await res.json());
    return parsed.success ? { kind: 'ready', content: parsed.data } : { kind: 'failed' };
  } catch {
    return { kind: 'failed' };
  }
}

/** The token of a page address `/e/<token>`, or an empty string for any other path. */
export function tokenOf(path: string): string {
  const match = /^\/e\/([^/]+)\/?$/.exec(path);
  if (!match?.[1]) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

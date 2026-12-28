import { z } from 'zod';

const KEY = 'oak-kept-page';
const KeptSchema = z.object({ file: z.string(), page: z.string() });

/** Remembers the open page of a document over a reload of this tab. */
export function keepPage(file: string | undefined, page: string | undefined): void {
  if (file === undefined || page === undefined) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ file, page }));
  } catch {
    // Without storage the document opens on its first page.
  }
}

/** The page to open `file` on after that reload; it counts once. */
export function takeKeptPage(file: string): string | undefined {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw === null) return undefined;
    sessionStorage.removeItem(KEY);
    const kept = KeptSchema.safeParse(JSON.parse(raw));
    return kept.success && kept.data.file === file ? kept.data.page : undefined;
  } catch {
    return undefined;
  }
}

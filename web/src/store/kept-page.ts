import { z } from 'zod';
import { KEYS, parsedOf, readTab, writeTab } from './browser-storage';

const KeptSchema = z.object({ file: z.string(), page: z.string() });

/** Remembers the open page of a document over a reload of this tab. */
export function keepPage(file: string | undefined, page: string | undefined): void {
  if (file !== undefined && page !== undefined) writeTab(KEYS.keptPage, JSON.stringify({ file, page }));
}

/** The page to open `file` on after that reload; it counts once. */
export function takeKeptPage(file: string): string | undefined {
  const raw = readTab(KEYS.keptPage);
  if (raw === undefined) return undefined;
  writeTab(KEYS.keptPage, undefined);
  const kept = KeptSchema.safeParse(parsedOf(raw));
  return kept.success && kept.data.file === file ? kept.data.page : undefined;
}

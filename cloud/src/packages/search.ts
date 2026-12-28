import { z } from 'zod';
import { PACKAGE_NAME } from 'oak-format/engine/model/four/limits.js';
import { PACKAGE_ORDERS } from '../../../src/cloud-api.js';

/** Lowercase without accents, so "Version" and "versión" find each other. */
export const normalizeSearch = (text: string): string => text.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');

/** What the search looks at. */
export const searchTextOf = ({ owner, name, title, author, description }: Record<'owner' | 'name' | 'title' | 'author' | 'description', string>): string =>
  normalizeSearch([title, `${owner}/${name}`, author, description].join('\n'));

/** The last package of a page: its place in the order, and its name to tell it from others with the same count. */
const CursorSchema = z
  .object({ order: z.enum(PACKAGE_ORDERS), rank: z.number(), owner: z.string(), name: z.string() })
  .refine(({ owner, name }) => PACKAGE_NAME.test(`${owner}/${name}`));
export type PackageCursor = z.infer<typeof CursorSchema>;

export const encodeCursor = (cursor: PackageCursor): string => Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');

export function decodeCursor(text: string): PackageCursor | undefined {
  try {
    return CursorSchema.safeParse(JSON.parse(Buffer.from(text, 'base64url').toString('utf8'))).data;
  } catch {
    return undefined;
  }
}

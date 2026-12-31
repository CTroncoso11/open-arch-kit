import { eq } from 'drizzle-orm';
import { PackagePageSchema, PackageVersionSchema, type PackagePage, type PackageVersion, type PublishPackage } from '../../src/cloud-api.js';
import type { CloudApp } from '../src/app.js';
import { DAY_MS, type CloudOptions } from '../src/config.js';
import { users } from '../src/db/schema.js';
import { Client, fakeGoogle, googleUser, startApp } from './helpers.js';

export const API = '/api/cloud';
export const at = (full: string, rest = ''): string => `${API}/packages/${full}${rest}`;

/** With Google, and without the limit of versions in a minute unless `opts` has limits. */
export const startCloud = (opts: Partial<CloudOptions> = {}): Promise<CloudApp> =>
  startApp({ mode: 'cloud', google: { clientId: 'id', clientSecret: 's' }, fetch: fakeGoogle, limits: { packagePublishesPerMinute: 1000 }, ...opts });

export interface PackText {
  version?: number;
  title?: string;
  author?: string;
  license?: string | null;
  hash?: string;
  /** The lines inside, without their two spaces. */
  lines?: string[];
}

export function packText(name: string, { version = 1, title, author, license = 'MIT', hash, lines = ['color brand "#c33c00"'] }: PackText = {}): string {
  const meta = Object.entries({ title, author, license: license ?? undefined, hash }).flatMap(([key, value]) => (value === undefined ? [] : [`${key}: ${JSON.stringify(value)}`]));
  return `package ${name} ${version}${meta.length > 0 ? ` [${meta.join(', ')}]` : ''}\n${lines.map((line) => `  ${line}\n`).join('')}`;
}

export type Publishing = PackText & Partial<Omit<PublishPackage, 'text'>>;

export function publishBody(name: string, { description = '', notes = '', level = 'public', teamId, basedOn, basedOnKey, ...pack }: Publishing = {}): PublishPackage {
  return { text: packText(name, pack), description, notes, level, ...(teamId === undefined ? {} : { teamId }), ...(basedOn === undefined ? {} : { basedOn }), ...(basedOnKey === undefined ? {} : { basedOnKey }), rights: true };
}

export const publish = async (c: Client, name: string, publishing?: Publishing): Promise<PackageVersion> => PackageVersionSchema.parse(await c.json('POST', `${API}/packages`, publishBody(name, publishing), 201));
export const publishStatus = (c: Client, name: string, publishing?: Publishing): Promise<number> => c.status('POST', `${API}/packages`, publishBody(name, publishing));
export const open = async (c: Client, name: string): Promise<PackageVersion> => PackageVersionSchema.parse(await c.json('GET', at(name)));
export const page = async (c: Client, query = ''): Promise<PackagePage> => PackagePageSchema.parse(await c.json('GET', `${API}/packages?${query}`));
export const names = ({ items }: PackagePage): string[] => items.map(({ owner, name }) => `${owner}/${name}`);

export const idOf = async (c: Client): Promise<string> => (await c.json<{ id: string }>('GET', `${API}/me`)).id;

/** As if the account had been made `days` ago. */
export async function age(app: CloudApp, c: Client, days: number): Promise<void> {
  await app.db
    .update(users)
    .set({ createdAt: new Date(Date.now() - days * DAY_MS) })
    .where(eq(users.id, await idOf(c)));
}

/** A browser with the account `account`, made 30 days ago, that publishes as `owner`. */
export async function author(app: CloudApp, account: string, owner = account): Promise<Client> {
  const c = await googleUser(app.url, account);
  await age(app, c, 30);
  await c.json('PUT', `${API}/packages-owner`, { owner });
  return c;
}

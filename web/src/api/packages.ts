import { z } from 'zod';
import {
  cloudPaths,
  DecisionBodySchema,
  JsonObjectSchema,
  PACKAGE_KEY_HEADER,
  PackageBlockSchema,
  PackageLevelBodySchema,
  PackageLikesSchema,
  PackageOwnerBodySchema,
  PackageOwnerSchema,
  PackagePageSchema,
  PackageVersionRowSchema,
  PackageVersionSchema,
  ReportBodySchema,
  ReviewRowSchema,
  type PackageBlock,
  type PackagePage,
  type PackageQuery,
  type PackageSummary,
  type PackageVersion,
  type PackageVersionRow,
  type PublishPackage,
  type ReportReason,
  type ReviewDecision,
  type ReviewRow,
} from '../../../src/cloud-api.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { send } from './cloud';

type PackageOwner = z.infer<typeof PackageOwnerSchema>;

interface CallOptions {
  method?: string;
  body?: unknown;
  /** The key of the link that the person came with. */
  key?: string | undefined;
}

const ask = (path: string, { method, body, key }: CallOptions): Promise<Response> => send(path, method, body, key === undefined ? undefined : { [PACKAGE_KEY_HEADER]: key });

async function read<S extends z.ZodType>(schema: S, path: string, request: CallOptions = {}): Promise<z.infer<S>> {
  const res = await ask(path, request);
  return schema.parse(await res.json());
}

async function run(path: string, request: CallOptions): Promise<void> {
  await ask(path, request);
}

interface ReportBody {
  reason: ReportReason;
  text: string;
}

/** `key` is the one of the link of a package, for who is not its author. */
export const packages = {
  search: (query: PackageQuery): Promise<PackagePage> => read(PackagePageSchema, cloudPaths.packageSearch(query)),

  latest: (owner: string, name: string, key?: string): Promise<PackageVersion> => read(PackageVersionSchema, cloudPaths.package(owner, name), { key }),

  version: (owner: string, name: string, version: number, key?: string): Promise<PackageVersion> => read(PackageVersionSchema, cloudPaths.packageVersion(owner, name, version), { key }),

  versions: (owner: string, name: string, key?: string): Promise<PackageVersionRow[]> => read(PackageVersionRowSchema.array(), cloudPaths.packageVersions(owner, name), { key }),

  publish: async (body: PublishPackage): Promise<PackageSummary> => (await read(PackageVersionSchema, cloudPaths.packages, { method: 'POST', body })).package,

  /** `teamId` only with the level `team`. */
  setLevel: (owner: string, name: string, body: z.infer<typeof PackageLevelBodySchema>): Promise<PackageVersion> => read(PackageVersionSchema, cloudPaths.package(owner, name), { method: 'PATCH', body }),
  /** Another key: the link of before stops working. */
  renewKey: (owner: string, name: string): Promise<PackageVersion> => read(PackageVersionSchema, cloudPaths.packageKey(owner, name), { method: 'POST' }),
  remove: async (owner: string, name: string): Promise<void> => run(cloudPaths.package(owner, name), { method: 'DELETE' }),

  like: (owner: string, name: string, key?: string): Promise<z.infer<typeof PackageLikesSchema>> => read(PackageLikesSchema, cloudPaths.packageLike(owner, name), { method: 'POST', key }),
  unlike: (owner: string, name: string, key?: string): Promise<z.infer<typeof PackageLikesSchema>> => read(PackageLikesSchema, cloudPaths.packageLike(owner, name), { method: 'DELETE', key }),

  favourite: async (owner: string, name: string, key?: string): Promise<void> => run(cloudPaths.packageFavourite(owner, name), { method: 'PUT', key }),
  unfavourite: async (owner: string, name: string, key?: string): Promise<void> => run(cloudPaths.packageFavourite(owner, name), { method: 'DELETE', key }),

  use: async (owner: string, name: string, key?: string): Promise<void> => run(cloudPaths.packageUse(owner, name), { method: 'POST', key }),

  report: async (owner: string, name: string, body: ReportBody, key?: string): Promise<void> => run(cloudPaths.packageReports(owner, name), { method: 'POST', body: ReportBodySchema.parse(body), key }),

  answer: (owner: string, name: string, text: string): Promise<PackageVersion> => read(PackageVersionSchema, cloudPaths.packageAnswer(owner, name), { method: 'POST', body: { text } }),

  owner: (): Promise<PackageOwner> => read(PackageOwnerSchema, cloudPaths.packageOwner),

  claimOwner: async (owner: string): Promise<string> => (await read(PackageOwnerSchema, cloudPaths.packageOwner, { method: 'PUT', body: PackageOwnerBodySchema.parse({ owner }) })).owner ?? owner,

  review: (): Promise<ReviewRow[]> => read(ReviewRowSchema.array(), cloudPaths.packageReview),

  decide: async (owner: string, name: string, decision: ReviewDecision, reason: string): Promise<void> =>
    run(cloudPaths.packageDecision(owner, name), { method: 'POST', body: DecisionBodySchema.parse({ decision, reason }) }),

  blocks: (): Promise<PackageBlock[]> => read(PackageBlockSchema.array(), cloudPaths.packageBlocks),
  unblock: async (owner: string): Promise<void> => run(cloudPaths.packageBlock(owner), { method: 'DELETE' }),

  /** The JSON content of a diagram of the server, to build a package from it. */
  diagram: async (id: string): Promise<JsonObject> => {
    const res = await send(`${cloudPaths.doc(id)}/export?format=json`);
    return JsonObjectSchema.parse(await res.json());
  },
};

export type { PackageBlock, PackageSummary, PackageVersion, PackageVersionRow, PublishPackage, ReportReason, ReviewDecision, ReviewRow };
export { REPORT_REASONS, PACKAGE_KINDS, PACKAGE_ORDERS, PACKAGE_LISTS, PACKAGE_LEVELS } from '../../../src/cloud-api.ts';
export type { PackageKind, PackageLevel, PackageList, PackageOrder, PackageQuery } from '../../../src/cloud-api.ts';

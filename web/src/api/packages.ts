import { z } from 'zod';
import {
  cloudPaths,
  DecisionBodySchema,
  JsonObjectSchema,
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

export type PackageOwner = z.infer<typeof PackageOwnerSchema>;

async function read<S extends z.ZodType>(schema: S, path: string, method?: string, body?: unknown): Promise<z.infer<S>> {
  const res = await send(path, method, body);
  return schema.parse(await res.json());
}

async function run(path: string, method: string, body?: unknown): Promise<void> {
  await send(path, method, body);
}

export interface ReportBody {
  reason: ReportReason;
  text: string;
}

export const packages = {
  search: (query: PackageQuery): Promise<PackagePage> => read(PackagePageSchema, cloudPaths.packageSearch(query)),

  latest: (owner: string, name: string): Promise<PackageVersion> => read(PackageVersionSchema, cloudPaths.package(owner, name)),

  version: (owner: string, name: string, version: number): Promise<PackageVersion> => read(PackageVersionSchema, cloudPaths.packageVersion(owner, name, version)),

  versions: (owner: string, name: string): Promise<PackageVersionRow[]> => read(PackageVersionRowSchema.array(), cloudPaths.packageVersions(owner, name)),

  publish: async (body: PublishPackage): Promise<PackageSummary> => (await read(PackageVersionSchema, cloudPaths.packages, 'POST', body)).package,

  /** `teamId` only with the level `team`. */
  setLevel: (owner: string, name: string, body: z.infer<typeof PackageLevelBodySchema>): Promise<PackageVersion> => read(PackageVersionSchema, cloudPaths.package(owner, name), 'PATCH', body),
  remove: async (owner: string, name: string): Promise<void> => run(cloudPaths.package(owner, name), 'DELETE'),

  like: (owner: string, name: string): Promise<z.infer<typeof PackageLikesSchema>> => read(PackageLikesSchema, cloudPaths.packageLike(owner, name), 'POST'),
  unlike: (owner: string, name: string): Promise<z.infer<typeof PackageLikesSchema>> => read(PackageLikesSchema, cloudPaths.packageLike(owner, name), 'DELETE'),

  favourite: async (owner: string, name: string): Promise<void> => run(cloudPaths.packageFavourite(owner, name), 'PUT'),
  unfavourite: async (owner: string, name: string): Promise<void> => run(cloudPaths.packageFavourite(owner, name), 'DELETE'),

  use: async (owner: string, name: string): Promise<void> => run(cloudPaths.packageUse(owner, name), 'POST'),

  report: async (owner: string, name: string, body: ReportBody): Promise<void> => run(cloudPaths.packageReports(owner, name), 'POST', ReportBodySchema.parse(body)),

  answer: (owner: string, name: string, text: string): Promise<PackageVersion> => read(PackageVersionSchema, cloudPaths.packageAnswer(owner, name), 'POST', { text }),

  owner: (): Promise<PackageOwner> => read(PackageOwnerSchema, cloudPaths.packageOwner),

  claimOwner: async (owner: string): Promise<string> => (await read(PackageOwnerSchema, cloudPaths.packageOwner, 'PUT', PackageOwnerBodySchema.parse({ owner }))).owner ?? owner,

  review: (): Promise<ReviewRow[]> => read(ReviewRowSchema.array(), cloudPaths.packageReview),

  decide: async (owner: string, name: string, decision: ReviewDecision, reason: string): Promise<void> =>
    run(cloudPaths.packageDecision(owner, name), 'POST', DecisionBodySchema.parse({ decision, reason })),

  blocks: (): Promise<PackageBlock[]> => read(PackageBlockSchema.array(), cloudPaths.packageBlocks),
  unblock: async (owner: string): Promise<void> => run(cloudPaths.packageBlock(owner), 'DELETE'),

  /** The JSON content of a diagram of the server, to build a package from it. */
  diagram: async (id: string): Promise<JsonObject> => {
    const res = await send(`${cloudPaths.doc(id)}/export?format=json`);
    return JsonObjectSchema.parse(await res.json());
  },
};

export type { PackageBlock, PackageSummary, PackageVersion, PackageVersionRow, PublishPackage, ReportReason, ReviewDecision, ReviewRow };
export { REPORT_REASONS, PACKAGE_KINDS, PACKAGE_ORDERS, PACKAGE_LISTS, PACKAGE_LEVELS } from '../../../src/cloud-api.ts';
export type { PackageKind, PackageLevel, PackageList, PackageOrder, PackageQuery } from '../../../src/cloud-api.ts';

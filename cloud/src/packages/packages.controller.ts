import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import {
  AnswerBodySchema,
  DecisionBodySchema,
  PACKAGE_KEY_HEADER,
  PackageLevelBodySchema,
  PackageOwnerBodySchema,
  PackageQuerySchema,
  PublishPackageSchema,
  ReportBodySchema,
  type PackageBlock,
  type PackagePage,
  type PackageVersion,
  type PackageVersionRow,
  type ReviewRow,
} from '../../../src/cloud-api.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { SessionsService, type Session } from '../auth/sessions.service.js';
import { RateLimitService, type RateBucket } from '../rate-limit.js';
import { PackagesService, type PackageLikes } from './packages.service.js';
import { ReviewsService } from './reviews.service.js';
import { packageNotFound } from './rows.js';

/** Postgres keeps no NUL in a text. */
function read<S extends z.ZodObject>(schema: S, value: unknown): z.infer<S> {
  const parsed = schema.parse(value);
  if (Object.values(parsed).some((field) => typeof field === 'string' && field.includes('\0'))) throw new BadRequestException(cloudTexts().http.badRequest);
  return parsed;
}

/** The key of the link that the caller came with. */
function keyOf(req: FastifyRequest): string | undefined {
  const key = req.headers[PACKAGE_KEY_HEADER];
  return typeof key === 'string' && key !== '' ? key : undefined;
}

@Controller('api/cloud')
export class PackagesController {
  constructor(
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(PackagesService) private readonly packages: PackagesService,
    @Inject(ReviewsService) private readonly reviews: ReviewsService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
  ) {}

  /** Who writes: somebody with an account. */
  private async account(req: FastifyRequest, bucket: RateBucket = 'packageAction'): Promise<Session> {
    const session = await this.sessions.require(req);
    if (session.user.kind === 'guest') throw new ForbiddenException(cloudTexts().packages.signIn);
    this.limits.take(req, bucket);
    return session;
  }

  /** Who reads: anybody. */
  private reader(req: FastifyRequest): Promise<Session | undefined> {
    this.limits.take(req, 'readPackage');
    return this.sessions.find(req);
  }

  private async reviewer(req: FastifyRequest): Promise<Session> {
    const session = await this.sessions.require(req);
    if (!this.packages.isReviewer(session)) throw packageNotFound();
    return session;
  }

  @Get('packages')
  async list(@Req() req: FastifyRequest, @Query() query: unknown): Promise<PackagePage> {
    return this.packages.list(await this.reader(req), read(PackageQuerySchema, query));
  }

  @Post('packages')
  async publish(@Req() req: FastifyRequest, @Body() body: unknown): Promise<PackageVersion> {
    return this.packages.publish(await this.account(req, 'publishPackage'), read(PublishPackageSchema, body));
  }

  @Get('packages/:owner/:name')
  async latest(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string): Promise<PackageVersion> {
    return this.packages.version(await this.reader(req), owner, name, { key: keyOf(req) });
  }

  @Patch('packages/:owner/:name')
  async setLevel(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string, @Body() body: unknown): Promise<PackageVersion> {
    const session = await this.account(req);
    const { level, teamId } = read(PackageLevelBodySchema, body);
    return this.packages.setLevel(session, owner, name, level, teamId);
  }

  @Delete('packages/:owner/:name')
  @HttpCode(204)
  async remove(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string): Promise<void> {
    await this.packages.remove(await this.account(req), owner, name);
  }

  @Post('packages/:owner/:name/key')
  @HttpCode(200)
  async renewKey(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string): Promise<PackageVersion> {
    return this.packages.renewKey(await this.account(req), owner, name);
  }

  @Get('packages/:owner/:name/versions')
  async versions(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string): Promise<PackageVersionRow[]> {
    return this.packages.versions(await this.reader(req), owner, name, keyOf(req));
  }

  @Get('packages/:owner/:name/versions/:version')
  async version(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string, @Param('version') version: string): Promise<PackageVersion> {
    if (!/^\d{1,4}$/.test(version)) throw new NotFoundException(cloudTexts().packages.versionNotFound);
    return this.packages.version(await this.reader(req), owner, name, { version: Number(version), key: keyOf(req) });
  }

  @Post('packages/:owner/:name/like')
  @HttpCode(200)
  async like(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string): Promise<PackageLikes> {
    return this.packages.like(await this.account(req), owner, name, keyOf(req));
  }

  @Delete('packages/:owner/:name/like')
  async unlike(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string): Promise<PackageLikes> {
    return this.packages.unlike(await this.account(req), owner, name, keyOf(req));
  }

  @Put('packages/:owner/:name/favourite')
  async favourite(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string): Promise<{ favourite: boolean }> {
    return this.packages.favourite(await this.account(req), owner, name, keyOf(req));
  }

  @Delete('packages/:owner/:name/favourite')
  async unfavourite(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string): Promise<{ favourite: boolean }> {
    return this.packages.unfavourite(await this.account(req), owner, name, keyOf(req));
  }

  @Post('packages/:owner/:name/use')
  @HttpCode(200)
  async use(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string): Promise<{ uses: number }> {
    this.limits.take(req, 'packageAction');
    return this.packages.use(await this.sessions.find(req), owner, name, keyOf(req));
  }

  @Post('packages/:owner/:name/reports')
  async report(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string, @Body() body: unknown): Promise<{ reported: boolean }> {
    await this.reviews.report(await this.account(req, 'reportPackage'), owner, name, read(ReportBodySchema, body), keyOf(req));
    return { reported: true };
  }

  @Post('packages/:owner/:name/answer')
  @HttpCode(200)
  async answer(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string, @Body() body: unknown): Promise<PackageVersion> {
    return this.reviews.answer(await this.account(req), owner, name, read(AnswerBodySchema, body).text);
  }

  @Get('packages-owner')
  async owner(@Req() req: FastifyRequest): Promise<{ owner: string | null }> {
    return this.packages.owner(await this.account(req, 'readPackage'));
  }

  @Put('packages-owner')
  async chooseOwner(@Req() req: FastifyRequest, @Body() body: unknown): Promise<{ owner: string }> {
    return this.packages.chooseOwner(await this.account(req), read(PackageOwnerBodySchema, body).owner);
  }

  @Get('packages-review')
  async reviewList(@Req() req: FastifyRequest): Promise<ReviewRow[]> {
    return this.reviews.reviews(await this.reviewer(req));
  }

  @Get('packages-blocks')
  async blockList(@Req() req: FastifyRequest): Promise<PackageBlock[]> {
    await this.reviewer(req);
    return this.reviews.blocks();
  }

  @Delete('packages-blocks/:owner')
  @HttpCode(204)
  async unblock(@Req() req: FastifyRequest, @Param('owner') owner: string): Promise<void> {
    await this.reviewer(req);
    if (owner.includes('\0')) throw packageNotFound();
    await this.reviews.unblock(owner);
  }

  @Post('packages-review/:owner/:name')
  @HttpCode(200)
  async decide(@Req() req: FastifyRequest, @Param('owner') owner: string, @Param('name') name: string, @Body() body: unknown): Promise<ReviewRow> {
    return this.reviews.decide(await this.reviewer(req), owner, name, read(DecisionBodySchema, body));
  }
}

import { Controller, Get, HttpException, HttpStatus, Inject, Param, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CONFIG, type CloudConfig } from '../config.js';
import { LinksService } from '../docs/links.service.js';
import { requestOrigin } from '../http.js';
import { RateLimitService } from '../rate-limit.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { linkViewTexts } from '../../../src/i18n/link-view.js';
import { renderViewPage, VIEW_FILE, VIEW_HEADERS } from './view-page.js';

@Controller()
export class EmbedController {
  private template: string | undefined;

  constructor(
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(LinksService) private readonly links: LinksService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
  ) {}

  @Get('e/:token')
  async page(@Req() req: FastifyRequest, @Res() res: FastifyReply, @Param('token') token: string): Promise<void> {
    res.headers(VIEW_HEADERS);
    const { status, title } = await this.outcome(req, token);
    this.template ??= await readFile(join(this.config.webDir, VIEW_FILE), 'utf8').catch(() => undefined);
    if (this.template === undefined) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE).type('text/plain; charset=utf-8').send(cloudTexts().http.noPanelBuild);
      return;
    }
    res.status(status).type('text/html; charset=utf-8').send(renderViewPage(this.template, { title, description: linkViewTexts().description, origin: requestOrigin(req, this.config.publicUrl) }));
  }

  /** Every refusal still gets the page: inside another site, it is what tells the reader why there is no diagram. */
  private async outcome(req: FastifyRequest, token: string): Promise<{ status: number; title: string }> {
    try {
      this.limits.take(req, 'viewLink');
      const { doc } = await this.links.viewSource(token);
      return { status: HttpStatus.OK, title: doc.title };
    } catch (err) {
      if (!(err instanceof HttpException)) throw err;
      const status = err.getStatus();
      const { busy, gone } = linkViewTexts();
      return { status, title: status === Number(HttpStatus.TOO_MANY_REQUESTS) ? busy : gone };
    }
  }
}

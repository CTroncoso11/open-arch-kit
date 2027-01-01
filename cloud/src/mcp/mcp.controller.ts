import { All, Controller, Inject, Logger, Req, Res, type OnApplicationShutdown } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { remoteMcpTexts } from '../../../src/i18n/remote-mcp.js';
import { speakIn } from '../../../src/i18n/request-lang.js';
import { tooLong } from '../../../src/mcp/input-limit.js';
import { TicketsService } from '../auth/tickets.service.js';
import { CONFIG, type CloudConfig } from '../config.js';
import { bearerToken, requestOrigin } from '../http.js';
import { GrantsService, type AppAccess } from '../oauth/grants.service.js';
import { challenge, MCP_PATH, resourceOf, SCOPE } from '../oauth/metadata.js';
import { RateLimitService } from '../rate-limit.js';
import { NoAnswer, WorkerPool } from './pool.js';

const MessageSchema = z.looseObject({ jsonrpc: z.literal('2.0'), id: z.union([z.string(), z.number()]).optional(), method: z.string().optional() });
type Message = z.infer<typeof MessageSchema>;

const PASSED_HEADERS = ['accept', 'content-type', 'mcp-protocol-version'];
/** The codes of JSON-RPC: a message that is not one, and the ones that each server gives a meaning. */
const [NOT_A_REQUEST, NO_ANSWER] = [-32600, -32000];

const headersOf = (req: FastifyRequest): Record<string, string> =>
  Object.fromEntries(
    PASSED_HEADERS.flatMap((name) => {
      const value = req.headers[name];
      return typeof value === 'string' ? [[name, value]] : [];
    }),
  );

const seconds = (ms: number): number => Math.ceil(ms / 1000);

const problem = (id: Message['id'], code: number, message: string): object => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

interface Answer {
  status: number;
  headers: Record<string, string>;
  body: string | object;
}

/** What goes to an app is read by an agent, whatever language the person uses in the editor. */
const textsForAgent = (): ReturnType<typeof remoteMcpTexts> => speakIn('en', remoteMcpTexts);

/** An error with the form that a tool gives it. `fail` is not used here, since it would load into the server all that draws. */
function toolError(message: string): object {
  const data = { error: { code: 'failed', message } };
  return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data, isError: true };
}

/** The model reads the result of a tool, and not every error of the protocol. */
const refusal = ({ id, method }: Message, status: number, text: string, headers: Answer['headers'] = {}): Answer =>
  method === 'tools/call'
    ? { status: 200, headers: {}, body: { jsonrpc: '2.0', id, result: toolError(text) } }
    : { status, headers, body: problem(id, NO_ANSWER, text) };

/** For who comes without a token, or with one that is not good any more. */
const stranger = (origin: string, hasToken: boolean): Answer => ({ status: 401, headers: { 'www-authenticate': challenge(origin, hasToken) }, body: { error: hasToken ? 'invalid_token' : 'unauthorized' } });

/** MCP over HTTP for the apps of the internet, without sessions: each request comes with its token and is answered whole. */
@Controller(MCP_PATH.slice(1))
export class McpController implements OnApplicationShutdown {
  private readonly logger = new Logger('mcp');
  private readonly pool: WorkerPool | undefined;
  /** Where this server answers from inside; known once it listens. */
  private innerUrl = '';

  constructor(
    @Inject(CONFIG) private readonly config: CloudConfig,
    @Inject(GrantsService) private readonly grants: GrantsService,
    @Inject(TicketsService) private readonly tickets: TicketsService,
    @Inject(RateLimitService) private readonly limits: RateLimitService,
  ) {
    this.pool = config.mcp && new WorkerPool(config.mcp);
  }

  reachableAt(url: string): void {
    this.innerUrl = url;
  }

  onApplicationShutdown(): void {
    this.pool?.close();
  }

  @All()
  async answer(@Req() req: FastifyRequest, @Res() res: FastifyReply): Promise<void> {
    const access = await this.enter(req, res);
    if (!access) return;
    // There is no stream to open and no session to end.
    if (req.method !== 'POST') return void res.status(405).header('allow', 'POST').send(problem(undefined, NO_ANSWER, 'POST'));
    const parsed = MessageSchema.safeParse(req.body);
    if (!parsed.success) return void res.status(400).send(problem(undefined, NOT_A_REQUEST, textsForAgent().oneByOne));
    const { id, method } = parsed.data;
    // A notice, or an answer to a question that this server never makes.
    if (id === undefined || method === undefined) return void res.status(202).send();
    const long = speakIn('en', () => tooLong(parsed.data.params));
    const { status, headers, body } = long === undefined ? await this.work(req, access, parsed.data) : refusal(parsed.data, 413, long);
    res.status(status).headers(headers).send(body);
  }

  private async enter(req: FastifyRequest, res: FastifyReply): Promise<AppAccess | undefined> {
    if (!this.limits.allows(req.ip, 'mcpIp')) return this.tooMany(res);
    const origin = requestOrigin(req, this.config.publicUrl);
    const token = bearerToken(req.headers.authorization);
    const access = token === undefined ? undefined : await this.grants.access(token, resourceOf(origin));
    if (!access) {
      const { status, headers, body } = stranger(origin, token !== undefined);
      res.status(status).headers(headers).send(body);
      return undefined;
    }
    return this.limits.allows(access.user.id, 'mcpAccount') ? access : this.tooMany(res);
  }

  private tooMany(res: FastifyReply): undefined {
    res.status(429).header('retry-after', '60').send(problem(undefined, NO_ANSWER, textsForAgent().busy));
    return undefined;
  }

  private async work(req: FastifyRequest, access: AppAccess, message: Message): Promise<Answer> {
    const publicUrl = requestOrigin(req, this.config.publicUrl);
    try {
      if (!this.pool) throw new NoAnswer('stopped');
      const { pool, innerUrl } = this;
      return await this.tickets.lend(access, async (ticket, out) => {
        // It could be put out after the door, when it had no ticket yet to take back.
        if (!(await this.grants.isOpen(access.id))) throw new NoAnswer('out');
        return pool.run(access.user.id, { request: { headers: headersOf(req), body: JSON.stringify(message) }, caller: { publicUrl, innerUrl, ticket, app: access.app, scope: SCOPE } }, out);
      });
    } catch (err) {
      if (!(err instanceof NoAnswer)) throw err;
      if (err.why === 'out') return stranger(publicUrl, true);
      this.logger.warn(err.why);
      const texts = textsForAgent();
      const wait = seconds(err.retryMs);
      const text = { busy: texts.busy, spent: texts.spent(wait), slow: texts.tooSlow(seconds(this.pool?.longestMs ?? 0)), heavy: texts.tooHeavy, stopped: texts.stopped }[err.why];
      return refusal(message, err.why === 'spent' ? 429 : 503, text, { 'retry-after': String(wait) });
    }
  }
}

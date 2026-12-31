import { z } from 'zod';
import type { SendTarget } from '../../../src/cloud-api.js';
import type { FetchFn } from '../config.js';
import { withTimeLimit } from '../provider-login.js';
import { ProviderError, type Granted, type Provider } from './provider.js';

const AUTHORIZE_URL = 'https://api.notion.com/v1/oauth/authorize';
const TOKEN_URL = 'https://api.notion.com/v1/oauth/token';
const REVOKE_URL = 'https://api.notion.com/v1/oauth/revoke';
const SEARCH_URL = 'https://api.notion.com/v1/search';
const BLOCKS_URL = 'https://api.notion.com/v1/blocks';
const NOTION_VERSION = '2026-12-01';
const PAGE_SIZE = 50;

const TokenAnswer = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).nullable().optional(),
  workspace_name: z.string().nullable().optional(),
});

/** The API names its errors in `code`; OAuth servers do it in `error`. */
const ErrorAnswer = z.object({ code: z.string().optional(), error: z.string().optional() }).transform(({ code, error }) => code ?? error ?? '');

const RichText = z.object({ plain_text: z.string() });
const PageProperty = z.object({ type: z.string(), title: z.array(RichText).optional() });
const PageAnswer = z.object({
  id: z.string().min(1),
  url: z.string().nullish(),
  icon: z.unknown().optional(),
  in_trash: z.boolean().nullish(),
  properties: z.record(z.string(), PageProperty),
});
const SearchAnswer = z.object({ results: z.array(z.unknown()) });
const EmojiIcon = z.object({ type: z.literal('emoji'), emoji: z.string() });

type Stage = 'auth' | 'read' | 'append';

const retryAfterOf = (header: string | null): number => {
  const parsed = Number.parseInt(header ?? '', 10);
  if (!Number.isFinite(parsed)) return 1;
  return Math.min(60, Math.max(1, parsed));
};

const errorCodeOf = async (res: Response): Promise<string | undefined> => {
  try {
    const parsed = ErrorAnswer.safeParse(await res.json());
    return parsed.success && /^\w{1,64}$/.test(parsed.data) ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};

function failureFor({ status, headers }: Response, code: string | undefined, stage: Stage): ProviderError {
  const message = `Notion respondió ${status}${code ? ` ${code}` : ''}.`;
  /** In OAuth calls a 401 is about the keys of the app, not about the person's permission. */
  if (status === 401 && stage !== 'auth') return new ProviderError('expired', message);
  if (status === 404) return new ProviderError('noPage', message);
  if (status === 400 || status === 403) return new ProviderError('refused', message);
  if (status === 429) return new ProviderError('busy', message, retryAfterOf(headers.get('retry-after')));
  return new ProviderError(stage === 'append' && status >= 500 ? 'unsure' : 'down', message);
}

const failure = async (res: Response, stage: Stage): Promise<ProviderError> => failureFor(res, await errorCodeOf(res), stage);

const httpsUrl = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  try {
    return new URL(raw).protocol === 'https:' ? raw : null;
  } catch {
    return null;
  }
};

const titleOf = (properties: z.infer<typeof PageAnswer>['properties']): string =>
  Object.values(properties)
    .find((property) => property.type === 'title')
    ?.title?.map((part) => part.plain_text)
    .join('') ?? '';

const iconOf = (raw: unknown): string | null => {
  const parsed = EmojiIcon.safeParse(raw);
  return parsed.success ? parsed.data.emoji : null;
};

async function answerOf<T>(res: Response, schema: z.ZodType<T>): Promise<T> {
  try {
    return schema.parse(await res.json());
  } catch {
    throw new ProviderError('down', 'Notion devolvió una respuesta no válida.');
  }
}

/** Notion's OAuth and pages; everything that goes wrong comes out as a `ProviderError`. */
export class NotionProvider implements Provider {
  private readonly fetchFn: FetchFn;

  constructor(
    private readonly config: { clientId: string; clientSecret: string },
    fetchFn: FetchFn,
  ) {
    this.fetchFn = withTimeLimit(fetchFn);
  }

  private async call(stage: Stage, method: 'POST' | 'PATCH', url: string, authorization: string, body: object): Promise<Response> {
    try {
      return await this.fetchFn(url, {
        method,
        headers: { authorization, 'notion-version': NOTION_VERSION, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new ProviderError(stage === 'append' ? 'unsure' : 'down', 'Notion no respondió.');
    }
  }

  private oauth(url: string, body: object): Promise<Response> {
    const keys = Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString('base64');
    return this.call('auth', 'POST', url, `Basic ${keys}`, body);
  }

  private async granted(res: Response): Promise<Granted> {
    const { access_token, refresh_token, workspace_name } = await answerOf(res, TokenAnswer);
    return { access: access_token, refresh: refresh_token ?? null, workspace: workspace_name ?? null };
  }

  authUrl(redirectUri: string, state: string): string {
    const params = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      owner: 'user',
      state,
    });
    return `${AUTHORIZE_URL}?${params.toString()}`;
  }

  async exchange(code: string, redirectUri: string): Promise<Granted> {
    const res = await this.oauth(TOKEN_URL, { grant_type: 'authorization_code', code, redirect_uri: redirectUri });
    if (!res.ok) throw await failure(res, 'auth');
    return this.granted(res);
  }

  async refresh(refreshToken: string): Promise<Granted | undefined> {
    const res = await this.oauth(TOKEN_URL, { grant_type: 'refresh_token', refresh_token: refreshToken });
    if (res.ok) return this.granted(res);
    const code = await errorCodeOf(res);
    if (res.status === 400 && code === 'invalid_grant') return undefined;
    throw failureFor(res, code, 'auth');
  }

  async revoke(token: string): Promise<void> {
    const res = await this.oauth(REVOKE_URL, { token });
    if (!res.ok) throw await failure(res, 'auth');
  }

  async targets(access: string, query: string): Promise<SendTarget[]> {
    const res = await this.call('read', 'POST', SEARCH_URL, `Bearer ${access}`, {
      query,
      page_size: PAGE_SIZE,
      filter: { property: 'object', value: 'page' },
      sort: { timestamp: 'last_edited_time', direction: 'descending' },
    });
    if (!res.ok) throw await failure(res, 'read');
    const { results } = await answerOf(res, SearchAnswer);
    return results.flatMap((result) => {
      const { success, data: page } = PageAnswer.safeParse(result);
      if (!success || page.in_trash) return [];
      return [{ id: page.id, title: titleOf(page.properties), icon: iconOf(page.icon), url: httpsUrl(page.url) }];
    });
  }

  async append(access: string, target: string, url: string): Promise<void> {
    const res = await this.call('append', 'PATCH', `${BLOCKS_URL}/${encodeURIComponent(target)}/children`, `Bearer ${access}`, {
      children: [{ type: 'embed', embed: { url } }],
    });
    if (!res.ok) throw await failure(res, 'append');
  }
}

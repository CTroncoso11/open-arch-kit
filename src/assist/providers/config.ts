export const PROVIDERS = ['anthropic', 'openai-compatible'] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-5-6';
export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface ProviderConfig {
  provider: ProviderId;
  model: string;
  key: string | undefined;
  baseUrl: string;
  /** How errors name an OpenAI-compatible provider. */
  name?: string;
  fetch: FetchLike;
  /** The request comes straight from a web page, which Anthropic requires the browser header for. */
  browser?: boolean;
}

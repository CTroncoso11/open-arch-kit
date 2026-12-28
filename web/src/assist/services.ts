import { DEFAULT_ASSIST_MODEL, type AssistProvider } from '../api/assist';

export const SERVICE_IDS = ['anthropic', 'openai', 'gemini', 'deepseek', 'openrouter', 'other'] as const;
export type ServiceId = (typeof SERVICE_IDS)[number];

export interface AssistService {
  /** Empty for `other`: the texts name it. */
  label: string;
  provider: AssistProvider;
  /** Empty: the provider's own default (or, for `other`, the one the user types). */
  baseUrl: string;
  /** Suggestions, the first one is the default; the field takes any name. */
  models: readonly string[];
  keyExample: string;
  keyUrl: string;
}

const OPENAI = 'openai-compatible';

/** The services with a known address. Their models were checked on 2026-12-24. */
export const SERVICES: Record<ServiceId, AssistService> = {
  anthropic: { label: 'Claude', provider: 'anthropic', baseUrl: '', models: [DEFAULT_ASSIST_MODEL, 'claude-opus-5-6', 'claude-haiku-5-5'], keyExample: 'sk-ant-…', keyUrl: 'https://console.anthropic.com/settings/keys' },
  openai: { label: 'OpenAI', provider: OPENAI, baseUrl: '', models: ['gpt-6.1-terra', 'gpt-6.3-astra', 'gpt-6.2-sol'], keyExample: 'sk-…', keyUrl: 'https://platform.openai.com/api-keys' },
  gemini: { label: 'Gemini', provider: OPENAI, baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'], keyExample: 'AIza…', keyUrl: 'https://aistudio.google.com/app/apikey' },
  deepseek: { label: 'DeepSeek', provider: OPENAI, baseUrl: 'https://api.deepseek.com', models: ['deepseek-flash', 'deepseek-v4-pro'], keyExample: 'sk-…', keyUrl: 'https://platform.deepseek.com/api_keys' },
  openrouter: { label: 'OpenRouter', provider: OPENAI, baseUrl: 'https://openrouter.ai/api/v1', models: ['google/gemini-3.8-flash', 'anthropic/claude-sonnet-5.6', 'deepseek/deepseek-v4.1-flash', 'openai/gpt-6.1-terra'], keyExample: 'sk-or-…', keyUrl: 'https://openrouter.ai/settings/keys' },
  other: { label: '', provider: OPENAI, baseUrl: '', models: [], keyExample: '', keyUrl: '' },
};

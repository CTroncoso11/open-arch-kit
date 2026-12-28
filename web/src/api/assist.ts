import type { ProviderId } from '../../../src/assist/providers/config.ts';

export { DEFAULT_ANTHROPIC_MODEL as DEFAULT_ASSIST_MODEL } from '../../../src/assist/providers/config.ts';
export type AssistProvider = ProviderId;

/** Who answers: the key travels only in a header of a request, never in its URL or its body. */
export interface AssistAuth {
  provider: AssistProvider;
  model: string;
  key: string;
  /** How errors name the service. */
  name?: string;
}

import type { Usage } from '../../src/assist/chat.js';
import type { EvalRequest } from './requests.js';

export interface Outcome {
  text: string;
  answer: string;
  changed: boolean;
  usage: Usage;
  /** Requests to the model. */
  steps: number;
}

/** One way of being the assistant. */
export type Side = (request: EvalRequest, service: { key: string; model: string }) => Promise<Outcome>;

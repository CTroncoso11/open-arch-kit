import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import type { ToolCall } from '../chat.js';

/** The arguments of a call as an object, the only thing that the services take back. */
export function argumentsOf(text: string): { input: JsonObject; broken?: string } {
  if (text.trim() === '') return { input: {} };
  try {
    const value: Json = JSON.parse(text);
    if (isObject(value)) return { input: value };
  } catch {
    /* The model wrote something else: it is told below. */
  }
  return { input: { INVALID_JSON: text }, broken: text };
}

export const callOf = (id: string, name: string, text: string): ToolCall => {
  const { input, broken } = argumentsOf(text);
  return broken === undefined ? { id, name, input } : { id, name, input: {}, broken };
};

/** Stands for an answer that was cut before it said anything: no service takes an empty message back. */
export const NOTHING_SAID = '(cut)';

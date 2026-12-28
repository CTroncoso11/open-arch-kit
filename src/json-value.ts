import { commandsTexts } from './i18n/commands.js';
import { isObject, type Json } from 'oak-format/engine/model/model.js';

export type JsonValue = Json;
export const isJsonObject = isObject;

/** Whether `v` is a value JSON can hold: no undefined, functions, symbols, NaN or cycles from JSON.parse. */
export function isJson(v: unknown): v is Json {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(isJson);
  return typeof v === 'object' && Object.values(v).every(isJson);
}

/** `data` as plain JSON text holds it; throws when it cannot be serialised or holds a non-JSON value. */
export function toJson(data: unknown): Json {
  const text = JSON.stringify(data);
  if (text === undefined) throw new Error(commandsTexts().raw.notJson);
  const parsed: unknown = JSON.parse(text);
  if (!isJson(parsed)) throw new Error(commandsTexts().raw.notJson);
  return parsed;
}

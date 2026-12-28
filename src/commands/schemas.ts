import { z } from 'zod';
import type { JsonObject } from '../model/index.js';
import { commandsTexts } from '../i18n/commands.js';
import { isJson } from '../json-value.js';

export const REF_HELP = 'id del elemento, "origen->destino" para una conexión, o ruta JSON como "edges.2"';
export const RefSchema = z.string().min(1).describe(`Elemento: ${REF_HELP}.`);
export const RefListSchema = z.array(z.string().min(1)).min(1).describe(`Elementos: ${REF_HELP}.`);

export const JsonObjectSchema = z
  .record(z.string(), z.unknown(), { error: () => commandsTexts().schema.jsonObject })
  .refine((v): v is JsonObject => isJson(v), { error: () => commandsTexts().schema.jsonObject });

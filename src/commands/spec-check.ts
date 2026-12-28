import type { z } from 'zod';
import type { JsonObject } from 'oak-format/engine/model/model.js';

const messages = (schema: z.ZodType, doc: JsonObject): string[] => schema.safeParse(doc).error?.issues.map(({ message }) => message) ?? [];

/** The first thing that the schema of a type says of an edit and did not say before it. */
export function firstWrong(schema: z.ZodType, before: JsonObject, after: JsonObject): string | undefined {
  const known = messages(schema, before);
  return messages(schema, after).find((message) => {
    const at = known.indexOf(message);
    if (at >= 0) known.splice(at, 1);
    return at < 0;
  });
}

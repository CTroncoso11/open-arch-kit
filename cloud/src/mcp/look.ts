import { createHash } from 'node:crypto';
import type { Look } from '../../../src/mcp/look-drawing.js';
import type { CloudDocDeps } from '../../../src/mcp/tools-cloud-docs.js';
import { drawingFor, smallNote } from '../../../src/mcp/look-drawing.js';
import { pictureOf } from './picture.js';

/** An agent often looks again at what did not change. Each image weighs 96 kB at most, and they go away with the process. */
const MAX_KEPT = 30;
const kept = new Map<string, Look>();

/** The image of a document where there is no browser. The name is of one document, so nobody gets the image of another one. */
export const lookWithoutBrowser: NonNullable<CloudDocDeps['look']> = async (doc, name, options) => {
  const key = createHash('sha256').update(JSON.stringify([name, options, doc])).digest('base64');
  const known = kept.get(key);
  if (known) {
    kept.delete(key);
    kept.set(key, known);
    return known;
  }
  const { rendered, data } = await drawingFor(doc, name, options);
  const { png, scale } = pictureOf(rendered, options.theme, options.part !== undefined);
  const look = { png, data: { ...data, ...smallNote(scale) } };
  kept.set(key, look);
  for (const oldest of kept.keys()) {
    if (kept.size <= MAX_KEPT) break;
    kept.delete(oldest);
  }
  return look;
};

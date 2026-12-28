import type { CloudDocDeps } from '../../../src/mcp/tools-cloud-docs.js';
import { drawingFor, smallNote } from '../../../src/mcp/look-drawing.js';
import { pictureOf } from './picture.js';

/** The image of a document where there is no browser. */
export const lookWithoutBrowser: NonNullable<CloudDocDeps['look']> = async (doc, name, options) => {
  const { rendered, text } = await drawingFor(doc, name, options);
  const { png, scale } = pictureOf(rendered, options.theme, options.part !== undefined);
  return { png, text: text + smallNote(scale) };
};

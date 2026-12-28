import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import { answeredMotion } from 'oak-format/engine/player/motion-query.js';
import { drawing } from '../../drawing/index';
import { previewDocument } from './preview-data';

export interface PreviewLook {
  animated: boolean;
  dark: boolean;
}

/**
 * Draws the sample diagram of a package in the drawing worker, as an image of its own: the styles and ids of a package
 * of another person stay inside it, and nothing in it can run.
 */
export async function renderPackagePreview(copy: PackageCopy, name: string, { animated, dark }: PreviewLook, signal?: AbortSignal): Promise<string> {
  const text = JSON.stringify(previewDocument(copy, name));
  const sheet = await drawing.sheet({ file: 'preview.json', text, format: animated ? 'svg-animated' : 'svg', options: { theme: dark ? 'dark' : 'light', background: 'transparent' } }, signal);
  // An image asks the system, and not the editor, whether to move: who calls has already asked both.
  const svg = answeredMotion(sheet.svg, animated);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

import type { PlayedTimeline } from 'oak-format/engine/motion/types.js';
import type { MotionPreset } from '../../../api/client';
import { fontFaceCss } from '../../../export/local/fonts';
import { exportLocally } from '../../../export/local/index';
import type { SourceText } from '../../../export/variant';
import type { Motion } from '../../../store/ui';
import { playableSvg } from './stage';

export interface Playable {
  svg: Blob;
  timeline: PlayedTimeline | undefined;
}

/** The animated export of a text, sized to fill its frame and with the letters of the drawing. */
export async function makePlayable(source: SourceText & { page?: string }, preset: MotionPreset, motion: Motion, signal: AbortSignal): Promise<Playable> {
  const fonts = fontFaceCss().catch(() => '');
  const { blob, timeline } = await exportLocally({ ...source, format: 'svg-animated', options: { motion: preset }, signal });
  return { svg: new Blob([playableSvg(await blob.text(), motion, await fonts)], { type: 'image/svg+xml' }), timeline };
}

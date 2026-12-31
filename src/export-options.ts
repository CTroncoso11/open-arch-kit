import type { MotionPreset } from 'oak-format/engine/motion/index.js';
import type { ExportBackground, ExportTheme } from 'oak-format/engine/theme.js';

export const OUT_FORMATS = ['svg', 'png', 'webp', 'pdf', 'html'] as const;
type OutFormat = (typeof OUT_FORMATS)[number];

/** Animated exports: edges get a dash-flow loop of MOTION.seconds. */
export const MOTION_FORMATS = ['svg-animated', 'gif', 'webp-animated', 'webm', 'mp4'] as const;
export type MotionFormat = (typeof MOTION_FORMATS)[number];
export const RENDER_FORMATS = [...OUT_FORMATS, ...MOTION_FORMATS] as const;
export type RenderFormat = OutFormat | MotionFormat;

export interface ExportOptions {
  /** Device pixel ratio of raster exports (PNG/WebP default 2, GIF/animated WebP/video default 1). */
  scale?: number;
  /** SVG default: transparent for the light theme, solid otherwise; raster and PDF default: solid. */
  background?: ExportBackground;
  theme?: ExportTheme;
  /** Motion preset of the animated formats; default: the diagram's animate.preset, else the dash loop. */
  motion?: MotionPreset;
  /** The id of the scenario that the animated formats play, in place of the animation of the diagram. */
  scenario?: string;
}

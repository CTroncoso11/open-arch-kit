import type { MotionPreset } from 'oak-format/engine/motion/index.js';
import type { ExportBackground, ExportTheme } from 'oak-format/engine/theme.js';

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

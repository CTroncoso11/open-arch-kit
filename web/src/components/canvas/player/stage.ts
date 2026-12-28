import { answeredMotion } from "oak-format/engine/player/motion-query.js";
import type { Motion } from "../../../store/ui";

export { NO_PREFERENCE } from "oak-format/engine/player/motion-query.js";

const ROOT = /<svg\b[^>]*>/;

function fitRoot(tag: string, motion: Motion): string {
  let out = tag
    .replace(/\swidth="[^"]*"/, ' width="100%"')
    .replace(/\sheight="[^"]*"/, ' height="100%"');
  if (motion === "system") return out;
  const cls = motion === "full" ? "motion-full" : "motion-reduced";
  out = /\sclass="/.test(out)
    ? out.replace(/\sclass="/, ` class="${cls} `)
    : out.replace(/^<svg\b/, `<svg class="${cls}"`);
  return out;
}

/**
 * The animated export sized to fill the player, with the panel's motion choice winning over the OS setting. `fonts` is
 * the CSS of the letters of the drawing: a file that is opened alone does not bring them, and the player must show what
 * the images show.
 */
export function playableSvg(svg: string, motion: Motion, fonts = ""): string {
  const fitted = svg.replace(ROOT, (tag) => fitRoot(tag, motion) + (fonts ? `<style>${fonts}</style>` : ""));
  return motion === "system" ? fitted : answeredMotion(fitted, motion === "full");
}

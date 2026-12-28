import { describe, expect, it } from "vitest";
import { playableSvg } from "./stage";

const SVG =
  '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="800" height="400" viewBox="0 0 800 400"><style>@media (prefers-reduced-motion: no-preference){.a{animation:x 1s}}@media (prefers-reduced-motion: reduce){.b{display:none}}</style><rect width="10" height="10"/></svg>';

describe("playableSvg", () => {
  it("fills the player and keeps the viewBox", () => {
    const out = playableSvg(SVG, "system");
    expect(out).toContain(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 800 400">',
    );
    expect(out).toContain('<rect width="10" height="10"/>');
    expect(out).toContain("prefers-reduced-motion: no-preference");
  });

  it("brings the fonts of the drawing, first of all", () => {
    expect(playableSvg(SVG, "system", "@font-face{x:y}")).toMatch(/viewBox="0 0 800 400"><style>@font-face\{x:y\}<\/style><style>/);
  });

  it("plays when the panel asks for full motion", () => {
    const out = playableSvg(SVG, "full");
    expect(out).toContain("@media all{.a");
    expect(out).toContain("@media not all{.b");
    expect(out).toMatch(/^<\?xml version="1.0"\?><svg class="motion-full"/);
  });

  it("stays still when the panel asks for reduced motion", () => {
    const out = playableSvg(
      SVG.replace("<svg ", '<svg class="oak-pulse" '),
      "reduced",
    );
    expect(out).toContain("@media not all{.a");
    expect(out).toContain("@media all{.b");
    expect(out).toContain('class="motion-reduced oak-pulse"');
  });
});

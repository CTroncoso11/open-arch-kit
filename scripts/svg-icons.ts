import { readFileSync } from 'node:fs';
import { z } from 'zod';

const LogosSchema = z.object({
  width: z.number().optional(),
  height: z.number().optional(),
  icons: z.record(z.string(), z.object({ body: z.string(), width: z.number().optional(), height: z.number().optional() })),
});
export type Logos = z.infer<typeof LogosSchema>;

export const readLogos = (path: string): Logos => LogosSchema.parse(JSON.parse(readFileSync(path, 'utf8')));

export interface VendorIcon {
  viewBox: string;
  body: string;
}

/** Inlines class-based <style> rules, drops metadata and prefixes ids so many icons can share one document. */
export function normalize(svg: string, prefix: string): VendorIcon {
  const open = /<svg\b[^>]*>/.exec(svg);
  if (!open) throw new Error(`${prefix}: no <svg>`);
  const viewBox = /viewBox="([^"]+)"/.exec(open[0])?.[1] ?? `0 0 ${/width="(\d+)/.exec(open[0])?.[1] ?? 24} ${/height="(\d+)/.exec(open[0])?.[1] ?? 24}`;
  let body = svg.slice(open.index + open[0].length, svg.lastIndexOf('</svg>'));

  const rules = new Map<string, string>();
  body = body.replace(/<style[^>]*>([\s\S]*?)<\/style>/g, (_m, css: string) => {
    for (const [, selectors, decls] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      for (const sel of (selectors ?? '').split(',')) {
        const cls = /^\s*\.([\w-]+)\s*$/.exec(sel)?.[1];
        if (cls) rules.set(cls, `${rules.get(cls) ?? ''}${(decls ?? '').trim().replace(/;?$/, ';')}`);
      }
    }
    return '';
  });
  body = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<title>[\s\S]*?<\/title>/g, '')
    .replace(/<desc>[\s\S]*?<\/desc>/g, '')
    .replace(/<defs>\s*<\/defs>/g, '')
    .replace(/\s(?:data-name|xml:space)="[^"]*"/g, '');
  body = body.replace(/<([a-zA-Z]+)\b([^>]*?)\sclass="([^"]+)"([^>]*?)(\/?)>/g, (_m, tag: string, a: string, cls: string, b: string, close: string) => {
    const inline = cls.split(/\s+/).map((c) => rules.get(c) ?? '').join('');
    const attrs = `${a}${b}`;
    const existing = /\sstyle="([^"]*)"/.exec(attrs);
    const style = `${inline}${existing?.[1] ?? ''}`;
    const rest = attrs.replace(/\sstyle="[^"]*"/, '');
    return `<${tag}${rest}${style ? ` style="${style}"` : ''}${close}>`;
  });

  const ids = [...body.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1] ?? '');
  for (const id of ids) {
    const safe = id.replace(/[^\w-]/g, '_');
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    body = body
      .replace(new RegExp(`\\sid="${esc}"`, 'g'), ` id="${prefix}-${safe}"`)
      .replace(new RegExp(`url\\(#${esc}\\)`, 'g'), `url(#${prefix}-${safe})`)
      .replace(new RegExp(`href="#${esc}"`, 'g'), `href="#${prefix}-${safe}"`);
  }
  return { viewBox, body: body.replace(/>\s+</g, '><').trim() };
}

export function logoIcon(logos: Logos, name: string, prefix: string): VendorIcon {
  const icon = logos.icons[name];
  if (!icon) throw new Error(`Falta ${name} en logos`);
  const w = icon.width ?? logos.width ?? 256;
  const h = icon.height ?? logos.height ?? 256;
  return normalize(`<svg viewBox="0 0 ${w} ${h}">${icon.body}</svg>`, prefix);
}

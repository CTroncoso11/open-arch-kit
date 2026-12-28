import { TECH } from 'oak-format/engine/tech.js';
import { ArchSpecSchema } from 'oak-format/engine/types.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { htmlDoc } from 'oak-format/engine/theme.js';
import { htmlToPng, closeBrowser } from '../src/browser.js';
const mode = (process.argv[2] ?? 'theme') as 'theme' | 'brand';
const CATEGORY_EN: Readonly<Record<string, string>> = {
  'Bases de datos': 'Databases',
  Mensajería: 'Messaging',
  Aplicación: 'Application',
  Infraestructura: 'Infrastructure',
  'Observabilidad y CI/CD': 'Observability and CI/CD',
  Genéricos: 'Generic',
};
const cats = new Map<string, string[]>();
for (const t of TECH.values()) {
  const spec = ArchSpecSchema.parse({ type: 'architecture', lang: 'en', iconColor: mode, legend: false, nodes: [{ id: 'n', tech: t.key, width: 200 }], edges: [] });
  const r = await renderDiagram(spec);
  const list = cats.get(t.category) ?? [];
  list.push(`<div style="width:212px">${r.svg}<div style="font:10px Consolas;color:#576B6E;margin-top:2px">${t.key}</div></div>`);
  cats.set(t.category, list);
}
const body = [...cats].map(([c, items]) => `<h3 style="margin:14px 0 6px">${CATEGORY_EN[c] ?? c}</h3><div style="display:flex;flex-wrap:wrap;gap:6px">${items.join('')}</div>`).join('');
await htmlToPng(htmlDoc({ title: 'g', body: `<div id="g" style="padding:16px;width:1560px">${body}</div>` }), `docs/catalog-${mode}.png`, { selector: '#g', scale: 1, width: 1600 });
await closeBrowser();

/// <reference path="./panel-data.d.ts" />
import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';
import { brandSearchIndex } from '../../src/icon-search.ts';
import { iconIndexFile, iconManifest, iconShardFile } from 'oak-format/engine/icon-libs.js';
import { iconShards } from 'oak-format/engine/icon-shards.js';
import { speakIn } from '../../src/i18n/request-lang.ts';
import type { Lang } from 'oak-format/engine/i18n/lang.js';
import { iconSprite, localStarters, vocab } from '../../src/live-data.ts';
import { localTemplates } from '../../src/templates.ts';
import { DIAGRAM_TYPES } from 'oak-format/engine/types.js';

const VIRTUAL_ID = 'virtual:panel-data';
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const DATA_PATH = /^\/data\/([0-9a-f]{12})\/(.+)$/;
const LANGS: readonly Lang[] = ['es', 'en'];

export interface PanelFile {
  path: string;
  text: string;
}

interface PanelAssets {
  hash: string;
  files: readonly PanelFile[];
}

/** Every static file of the panel data directory, by path relative to `/data/<hash>/`. */
export function panelFiles(): PanelFile[] {
  const files: PanelFile[] = iconShards().map((shard, n) => ({ path: `icons/${n}.json`, text: JSON.stringify(shard) }));
  for (const lang of LANGS) {
    files.push({ path: `vocab/${lang}.json`, text: speakIn(lang, () => JSON.stringify(vocab())) });
    files.push({ path: `templates/${lang}.json`, text: speakIn(lang, () => JSON.stringify(localTemplates())) });
    for (const type of DIAGRAM_TYPES) {
      files.push({ path: `starters/${lang}/${type}.json`, text: speakIn(lang, () => JSON.stringify(localStarters()[type])) });
    }
  }
  files.push({ path: 'sprite.svg', text: iconSprite() });
  files.push({ path: 'brands.json', text: JSON.stringify(brandSearchIndex()) });
  const manifest = iconManifest();
  files.push({ path: 'icon-libs/manifest.json', text: JSON.stringify(manifest) });
  for (const meta of manifest.libs) {
    if (meta.status !== 'ready') continue;
    const index = iconIndexFile(meta.id);
    if (!index) throw new Error(`No index for icon library ${meta.id}`);
    files.push({ path: `icon-libs/${meta.id}/index.json`, text: JSON.stringify(index) });
    for (let n = 0; n < meta.shards; n++) {
      const shard = iconShardFile(meta.id, n);
      if (!shard) throw new Error(`No shard ${n} for icon library ${meta.id}`);
      files.push({ path: `icon-libs/${meta.id}/${n}.json`, text: JSON.stringify(shard) });
    }
  }
  return files;
}

function panelAssets(): PanelAssets {
  const files = panelFiles();
  const digest = createHash('sha256');
  for (const file of files) {
    digest.update(file.path);
    digest.update('\0');
    digest.update(file.text);
  }
  return { hash: digest.digest('hex').slice(0, 12), files };
}

const contentType = (path: string): string => (path.endsWith('.json') ? 'application/json; charset=utf-8' : 'image/svg+xml; charset=utf-8');

/** Vite plugin that emits the panel data files and exposes their base path as `virtual:panel-data`. */
export function panelData(): Plugin {
  let assets: PanelAssets | undefined;
  const data = (): PanelAssets => (assets ??= panelAssets());
  return {
    name: 'oak-panel-data',
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      const { hash } = data();
      return `export const DATA_BASE = ${JSON.stringify(`/data/${hash}`)};`;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const match = DATA_PATH.exec((req.url ?? '').split('?')[0] ?? '');
        if (!match || (req.method !== undefined && req.method !== 'GET' && req.method !== 'HEAD')) {
          next();
          return;
        }
        const current = data();
        if (match[1] !== current.hash) {
          next();
          return;
        }
        const file = current.files.find((entry) => entry.path === match[2]);
        if (!file) {
          next();
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', contentType(file.path));
        res.end(req.method === 'HEAD' ? undefined : file.text);
      });
    },
    generateBundle() {
      const { hash, files } = data();
      for (const file of files) {
        this.emitFile({ type: 'asset', fileName: `data/${hash}/${file.path}`, source: file.text });
      }
    },
  };
}

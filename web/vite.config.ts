import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { browserPlatform } from './build/browser-platform.ts';
import { libraryLicences, OWN_NOTICE, panelNotices } from './build/notices.ts';
import { panelData } from './build/panel-data.ts';
import { wasmBrotli } from './build/wasm-brotli.ts';
import { detectScript } from './src/i18n/detect.ts';

const api = process.env.OAK_API ?? 'http://127.0.0.1:4800';
const local = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

const noNodeModules = (): Plugin => ({
  name: 'oak-no-node-modules',
  enforce: 'pre',
  resolveId(id, importer) {
    if (id.startsWith('node:') && !process.env.VITEST) throw new Error(`El bundle web no puede importar '${id}' (importado desde ${importer ?? 'desconocido'}).`);
    return null;
  },
});

const language = (): Plugin => ({
  name: 'oak-language',
  transformIndexHtml: (html, ctx) => (ctx.filename.endsWith('view.html') ? html : [{ tag: 'script', children: detectScript(), injectTo: 'head' }]),
});

/** Only the online editor counts its use: the npm package goes without the code that does it, and check-package.ts looks for it. */
const noAnalytics = (): Plugin => ({
  name: 'oak-no-analytics',
  enforce: 'pre',
  load: (id) => (process.env.OAK_PANEL_ONLY && id === local('src/api/analytics.ts') ? 'export const countUse = () => {};' : null),
});

/** The engine carries its layout inside a module for Node, which no browser asks for. */
const noNodeLayout = (): Plugin => ({
  name: 'oak-no-node-layout',
  enforce: 'pre',
  apply: 'build',
  load: (id) => (/\/oak-format\/dist\/elk-node\.js$/.test(id) ? "export default '';" : null),
});

const LAYOUT_FILES = new Set(['elk.wasm', 'org_eclipse_elk_wasm_bg.wasm']);
/** The page and the workers bring the same layout engine under two names: with one name, it is one file and one download. */
const assetFileNames = ({ names }: { names: readonly string[] }): string => (names.some((name) => LAYOUT_FILES.has(name)) ? 'assets/elk-[hash][extname]' : 'assets/[name]-[hash][extname]');

const licences = libraryLicences();

/** The public page of a diagram is served by the online server only: the npm package goes without it. */
const pages = { index: local('index.html'), ...(process.env.OAK_PANEL_ONLY ? {} : { view: local('view.html') }) };

export default defineConfig({
  plugins: [browserPlatform(), noNodeModules(), noNodeLayout(), noAnalytics(), panelData(), language(), wasmBrotli(), panelNotices(), licences.write, react(), tailwindcss()],
  base: '/',
  resolve: {
    alias: { 'oak-sync': local('../src/sync/index.ts'), 'elk-rs': local('../node_modules/@openedges/elk-layout') },
    dedupe: ['yjs', 'zod'],
  },
  worker: {
    format: 'es',
    plugins: () => [browserPlatform(), noNodeModules(), licences.collect],
    rolldownOptions: { output: { postBanner: OWN_NOTICE, assetFileNames } },
  },
  optimizeDeps: { exclude: ['oak-format'] },
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
    rolldownOptions: { input: pages, output: { postBanner: OWN_NOTICE, assetFileNames } },
  },
  server: {
    fs: { allow: ['..'] },
    // `engine:watch` of oak-format writes into the installed package.
    watch: { ignored: ['!**/node_modules/oak-format/**'] },
    port: Number(process.env.OAK_WEB_PORT ?? 5173),
    proxy: { '/api': { target: api, changeOrigin: false }, '/sync': { target: api, ws: true } },
  },
});

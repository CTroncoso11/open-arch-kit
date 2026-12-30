/// <reference path="../../build/panel-data.d.ts" />
import { DATA_BASE } from 'virtual:panel-data';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { isCollab } from '../sync/mode';
import type { DrawingDeps } from './client';

/** What a drawing worker of this page needs. */
export const DEPS: DrawingDeps = {
  startWorker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
  lang: uiLang(),
  dataBase: DATA_BASE,
  fileRefs: () => (isCollab() ? 'refuse' : 'fetch'),
};

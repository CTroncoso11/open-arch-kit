/// <reference path="../../build/panel-data.d.ts" />
import { DATA_BASE } from 'virtual:panel-data';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { isCollab } from '../sync/mode';
import { createDrawing } from './client';

export const drawing = createDrawing({
  startWorker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
  lang: uiLang(),
  dataBase: DATA_BASE,
  fileRefs: () => (isCollab() ? 'refuse' : 'fetch'),
});

export const afterFirstPaint = (work: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(work, 0));
  else setTimeout(work, 0);
};

if (import.meta.env.MODE !== 'test') afterFirstPaint(() => drawing.start());

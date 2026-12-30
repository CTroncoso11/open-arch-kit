import { cloudTexts } from '../../../../src/i18n/cloud.ts';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { nameFrom, slug } from 'oak-format/engine/names.js';
import { useCloud } from '../../components/cloud/state';
import { oakText } from '../../spec/codec';
import { currentFileDoc, useDoc } from '../../store/doc';
import type { DocFormat } from '../../../../src/sync/json-yjs.ts';

const baseName = (): string => {
  const cloudDoc = useCloud.getState().current;
  if (cloudDoc) return slug(cloudDoc.title);
  const file = useDoc.getState().file;
  return file ? nameFrom(file) : panelTexts().export.defaultName;
};

/** The open document as a downloadable JSON or .oak file, with the same text and name as the cloud export. */
export function documentFile(format: DocFormat): { blob: Blob; name: string } {
  const doc = currentFileDoc();
  if (!doc) throw new Error(panelTexts().export.noDocument);
  const name = `${baseName()}.${format}`;
  if (format === 'json') {
    const text = `${JSON.stringify(doc, null, 2)}\n`;
    return { blob: new Blob([text], { type: 'application/json;charset=utf-8' }), name };
  }
  const text = oakText(doc);
  if (text === undefined) throw new Error(cloudTexts().docs.jsonOnly);
  return { blob: new Blob([text.endsWith('\n') ? text : `${text}\n`], { type: 'text/plain;charset=utf-8' }), name };
}

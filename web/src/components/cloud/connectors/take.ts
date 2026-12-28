import { cloud, CloudError, type ConnectorLink, type ConnectorSite, type SendTarget } from '../../../api/cloud';
import { errorText } from '../../../api/errors';
import { saveBlob, shownPage } from '../../../export/actions';
import { copyTextLater } from '../../../export/clipboard';
import { exportLocally } from '../../../export/local/index';
import { codecFor, formatOf, oakText } from '../../../spec/codec';
import { currentDoc, useDoc } from '../../../store/doc';
import { isObject } from 'oak-format/engine/model/model.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { cloudTexts } from '../../../../../src/i18n/cloud.ts';
import { connectorsTexts } from '../../../../../src/i18n/connectors.ts';
import { pasteText, svgName } from './sites';

/* Taking the open diagram to a place: the panel and the quick actions of «Compartir» do it the same way. */

const MAX_NAME = 60;

export const pageName = (target: Pick<SendTarget, 'title'>): string => target.title.trim() || connectorsTexts().send.untitled;
/** The title inside a sentence: a very long one never pushes the buttons out of sight nor hides the end of the sentence. */
export const shortName = (target: Pick<SendTarget, 'title'>): string => {
  const letters = [...pageName(target)];
  return letters.length > MAX_NAME ? `${letters.slice(0, MAX_NAME).join('').trimEnd()}…` : letters.join('');
};

/** The server says when nothing was written; any other end (no answer, or one that cannot be read) may have reached the page. */
export function sendErrorText(err: unknown): string {
  const known = err instanceof CloudError && (err.status < 500 || err.status === 502);
  return known ? errorText(err) : cloudTexts().connections.unsure;
}

/** The diagram as `.oak` text; undefined when it cannot be written so. */
export function oakOf(file: string | undefined, text: string): string | undefined {
  if (!file) return undefined;
  if (formatOf(file) === 'oak') return text;
  const doc = codecFor(file).parse(text);
  return doc && oakText(doc);
}

export const noOakText = (file: string | undefined): string => (file ? cloudTexts().docs.jsonOnly : panelTexts().export.noDocument);

/** Copies what the person pastes in `place`. `onMade` gets the link even when the browser then refuses the copy. */
export async function copySiteLink(docId: string, place: ConnectorSite, title: string, onMade: (link: ConnectorLink) => void): Promise<void> {
  const text = async (): Promise<string> => {
    const made = await cloud.connectorLink(docId, place);
    onMade(made);
    return pasteText(place, made.url, title);
  };
  await copyTextLater(text());
}

/** The SVG for a repository, with its animation when it has one. */
export async function downloadSvg(title: string): Promise<void> {
  const { file, text } = useDoc.getState();
  if (!file) throw new Error(panelTexts().export.noDocument);
  const page = shownPage();
  const { blob } = await exportLocally({
    file,
    text,
    ...(page === undefined ? {} : { page }),
    format: isObject(currentDoc()?.animate) ? 'svg-animated' : 'svg',
    // Solid: on the dark theme of GitHub the dark lines would be lost.
    options: { theme: 'light', background: 'solid' },
  });
  saveBlob(blob, svgName(title));
}

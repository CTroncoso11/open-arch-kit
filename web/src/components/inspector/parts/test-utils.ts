import type { LiveFile } from '../../../api/schemas';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { currentDoc, useDoc } from '../../../store/doc';
import { useSelection } from '../../../store/selection';
import { useWorkspace } from '../../../store/workspace';
import { EMPTY_VOCAB, liveFile, stubFetch } from '../../../test/setup-dom';

/** Opens `doc` as the current editable file (no autosave, no network) and selects `paths`. */
export function openPartDoc(doc: JsonObject, kind: LiveFile['kind'], paths: string[] = [], path = 'demo.json'): void {
  stubFetch(() => new Response('inesperado', { status: 500 }));
  useWorkspace.setState({ files: [liveFile(path, kind, 'json')], current: path, vocab: EMPTY_VOCAB });
  useDoc.setState({ file: path, text: `${JSON.stringify(doc, null, 2)}\n`, saved: '', past: [], future: [], autosave: false });
  useSelection.getState().select(paths.length > 0 ? { kind: 'node', ids: paths } : { kind: 'none' });
}

export function docNow(): JsonObject {
  const doc = currentDoc();
  if (!doc) throw new Error('documento inválido');
  return doc;
}

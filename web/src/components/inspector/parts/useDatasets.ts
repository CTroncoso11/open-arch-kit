import type { Dataset } from 'oak-format/engine/model/data/types.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { currentFileDoc, useParsedDoc } from '../../../store/doc';

/** The tables that the open diagram can read: those of its file and its own ones. */
export function useDatasets(): Record<string, Dataset> {
  const doc = useParsedDoc();
  const file = currentFileDoc();
  return { ...(file ? definitionsIn(file).datasets : {}), ...(doc ? definitionsIn(doc).datasets : {}) };
}

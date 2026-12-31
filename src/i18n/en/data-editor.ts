import { counted } from 'oak-format/engine/i18n/counted.js';
import type { dataEditorEs } from '../es/data-editor.js';
import { NEW_PACKET } from '../new-data.js';

export const dataEditorEn: typeof dataEditorEs = {
  newNames: { packet: NEW_PACKET.en, body: 'body', table: 'table' },
  name: 'Name',
  noDiagram: 'Open a diagram to add data to it.',
  onlyArchitecture: 'Endpoints go in the boxes of an architecture diagram.',
  needsBox: 'Put a box in the diagram first: the endpoint goes inside it.',
  notInBox: 'That element cannot have endpoints.',
  shownIn: 'Shown in',
  nowhere: 'No box',
  inMany: (boxes) => counted(boxes, 'box', 'boxes'),
  isIn: 'It is in',
  id: 'Id',
  useRows: 'Use this data',
};

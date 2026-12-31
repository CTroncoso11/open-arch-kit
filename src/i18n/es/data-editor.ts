import { counted } from 'oak-format/engine/i18n/counted.js';
import { NEW_PACKET } from '../new-data.js';

/** What is made in «Datos» and the editor of each kind of datum. */
export const dataEditorEs = {
  /** How a new one is called; a number goes after it when the name is taken. */
  newNames: { packet: NEW_PACKET.es, body: 'cuerpo', table: 'tabla' },
  name: 'Nombre',
  noDiagram: 'Abre un diagrama para agregarle datos.',
  onlyArchitecture: 'Los endpoints van en las cajas de un diagrama de arquitectura.',
  needsBox: 'Pon primero una caja en el diagrama: el endpoint va dentro de ella.',
  notInBox: 'Esa pieza no puede tener endpoints.',
  shownIn: 'Se ve en',
  nowhere: 'Ninguna caja',
  inMany: (boxes: number) => counted(boxes, 'caja', 'cajas'),
  isIn: 'Está en',
  id: 'Id',
  useRows: 'Usar estos datos',
};

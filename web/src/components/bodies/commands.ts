import type { BodyFormat } from 'oak-format/engine/model/data/types.js';
import { runUi } from '../../commands/run';
import type { StyleLevel } from '../styles/look';

/** What the editor asks of `body_edit`; the name of the body and its level are added when it runs. */
export type BodyOp =
  | { action: 'create'; format: BodyFormat; text: string }
  | { action: 'set'; text?: string; format?: BodyFormat; type?: string | null }
  | { action: 'convert'; format: BodyFormat }
  | { action: 'rename'; to: string };

/** True when the file changed. */
export const runBody = (name: string, level: StyleLevel | undefined, op: BodyOp): boolean => runUi('body_edit', { ...op, name, ...(level ? { level } : {}) }, { keepSelection: true }).changed;

/** What a body of each format has before a person writes it. */
export const BODY_STARTS: Readonly<Record<BodyFormat, string>> = {
  json: '{\n  "id": 1\n}',
  xml: '<pedido>\n  <id>1</id>\n</pedido>',
  yaml: 'id: 1',
  csv: 'id,producto\n1,Zapatillas',
  form: 'id=1',
  multipart: '--x\nContent-Disposition: form-data; name="id"\n\n1\n--x--',
  sql: 'SELECT * FROM pedidos;',
  graphql: 'query { pedidos { id } }',
  text: 'Hola',
};

import { z } from 'zod';
import {
  bindRelation,
  clearRelationKey,
  edgeAt,
  KEY_REFUSAL_TEXT,
  setRelationKey,
  type JsonObject,
} from '../model/index.js';
import { edgeIndex, hasOtherRelation } from './edges.js';
import { isRefusal, targetRef } from './refs.js';
import { RefSchema } from './schemas.js';
import { defineCommand, edited, refuse } from './types.js';
import { commandsTexts } from '../i18n/commands.js';

export const relationKeyCommand = defineCommand({
  name: 'relation_key',
  title: 'Clave de una relación',
  description:
    'Fija qué columnas forman la clave foránea de una relación ER: fromColumns[i] de la tabla from se empareja con toColumns[i] de la tabla to; el lado muchos guarda la clave. action auto la deduce y crea las columnas que falten, set escribe fromColumns y toColumns, y clear quita el vínculo. Un solo paso deshacible.',
  args: z.object({
    id: RefSchema.describe('Relación ER: "origen->destino" o "relations.N".'),
    action: z.enum(['auto', 'set', 'clear']).describe('auto deduce la clave, set escribe las columnas indicadas y clear quita el vínculo.'),
    fromColumns: z.array(z.string()).optional().describe('Columnas de la tabla from que forman la clave; con set van junto con toColumns.'),
    toColumns: z.array(z.string()).optional().describe('Columnas de la tabla to que forman la clave; con set van junto con fromColumns.'),
  }),
  scope: 'diagram',
  types: ['er'],
  run(doc, { id, action, fromColumns, toColumns }) {
    const index = edgeIndex(doc, id, 'relation_key');
    if (isRefusal(index)) return refuse(index.refused);
    const relation = edgeAt(doc, index);
    if (!relation) return refuse(KEY_REFUSAL_TEXT.missing);
    const t = commandsTexts().er;
    const selection = { kind: 'edge' as const, index };
    const touched = [targetRef(doc, { kind: 'edge', index })];
    let next: JsonObject;
    let summary: string;
    if (action === 'auto') {
      const from = typeof relation.from === 'string' ? relation.from : '';
      const to = typeof relation.to === 'string' ? relation.to : '';
      const cleared = clearRelationKey(doc, index);
      const create = !hasOtherRelation(cleared, index, from, to);
      const bound = bindRelation(cleared, index, { create });
      if ('refused' in bound) return refuse(KEY_REFUSAL_TEXT[bound.refused]);
      next = bound.doc;
      summary = t.linkedKey(id);
    } else if (action === 'set') {
      if (fromColumns === undefined || toColumns === undefined) return refuse(`relation_key: ${t.setNeeds}`);
      const keyed = setRelationKey(doc, index, fromColumns, toColumns);
      if ('refused' in keyed) return refuse(keyed.refused);
      next = keyed.doc;
      summary = t.setKey(id);
    } else {
      next = clearRelationKey(doc, index);
      summary = t.clearedKey(id);
    }
    return edited(doc, next, touched, summary, selection);
  },
});

export const ER_COMMANDS = [relationKeyCommand];

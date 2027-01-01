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

const relationKeyCommand = defineCommand({
  name: 'relation_key',
  title: 'Key of a relation',
  description:
    'Sets which columns form the foreign key of an ER relation: fromColumns[i] of the from table pairs with toColumns[i] of the to table; the many side holds the key. action auto infers it and creates the missing columns, set writes fromColumns and toColumns, and clear removes the link. One undoable step.',
  args: z.object({
    id: RefSchema.describe('ER relation: "from->to" or "relations.N".'),
    action: z.enum(['auto', 'set', 'clear']).describe('auto infers the key, set writes the given columns and clear removes the link.'),
    fromColumns: z.array(z.string()).optional().describe('Columns of the from table that form the key; with set they go together with toColumns.'),
    toColumns: z.array(z.string()).optional().describe('Columns of the to table that form the key; with set they go together with fromColumns.'),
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

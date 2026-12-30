import { addBranch } from '../../../spec/parts/sequence';
import { str } from '../../../spec/parts/common';
import { objectAt } from 'oak-format/engine/model/path.js';
import { editParts } from '../../canvas/part-actions';
import { Button } from '../../ui/Button';
import { HEADING, ICON_COLOR, LANG, LEGEND, STATUS, type FieldDef } from '../fields';
import { Actions } from '../InspectorParts';
import { BodySection } from '../../bodies/BodySection';
import type { PartExtraProps, PartViews } from './types';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

const BRANCHED: readonly string[] = ['alt', 'par', 'critical'];

const PARTICIPANT: readonly FieldDef[] = [
  { k: 'label', label: texts.common.text, t: 'text' },
  {
    k: 'kind',
    label: texts.field.kind,
    t: 'choice',
    half: true,
    options: texts.sequence.participants,
  },
  STATUS,
  { k: 'tech', label: texts.field.tech, t: 'tech' },
  { k: 'icon', label: texts.field.icon, t: 'icon' },
  { k: 'id', label: texts.field.id, t: 'id' },
];

const MESSAGE: readonly FieldDef[] = [
  { k: 'from', label: texts.field.from, t: 'ref', half: true },
  { k: 'to', label: texts.field.to, t: 'ref', half: true },
  { k: 'label', label: texts.common.text, t: 'text' },
  { k: 'labelAt', label: texts.sequence.labelAt, t: 'slider', percent: true, min: 0, max: 1, step: 0.05, needs: 'label' },
  {
    k: 'kind',
    label: texts.field.kind,
    t: 'choice',
    half: true,
    options: texts.sequence.messages,
  },
  STATUS,
  { k: 'activate', label: texts.sequence.activate, t: 'check', half: true },
  { k: 'deactivate', label: texts.sequence.deactivate, t: 'check', half: true },
];

const NOTE: readonly FieldDef[] = [
  { k: 'note', label: texts.field.note, t: 'textarea' },
  { k: 'over', label: texts.sequence.over, t: 'refs', min: 1, max: 2 },
  { k: 'side', label: texts.sequence.side, t: 'choice', options: texts.sequence.sides },
];

const BLOCK: readonly FieldDef[] = [
  {
    k: 'block',
    label: texts.sequence.blockKind,
    t: 'choice',
    options: texts.sequence.blocks,
  },
  { k: 'label', label: texts.sequence.condition, t: 'text' },
];

const HINT = texts.sequence.hint;

function BranchAction({ doc, path }: PartExtraProps) {
  if (!BRANCHED.includes(str(objectAt(doc, path)?.block))) return null;
  return (
    <Actions>
      <Button onClick={() => editParts((d) => addBranch(d, path))}>{texts.sequence.addElse}</Button>
    </Actions>
  );
}

const MessageBody = ({ doc, path }: PartExtraProps) => <BodySection holder={{ message: path }} value={objectAt(doc, path)?.body} />;

export const sequenceViews: PartViews = {
  root: {
    tag: texts.sequence.rootTag,
    fields: [
      ...HEADING,
      { k: 'autonumber', label: texts.sequence.autonumber, t: 'check', half: true },
      ICON_COLOR,
      LANG,
      LEGEND,
    ],
    hint: HINT,
  },
  participant: { tag: texts.sequence.participantTag, fields: PARTICIPANT, hint: HINT },
  message: { tag: texts.sequence.messageTag, fields: MESSAGE, extra: MessageBody, hint: HINT },
  note: { tag: texts.sequence.noteTag, fields: NOTE, hint: HINT },
  divider: { tag: texts.sequence.dividerTag, fields: [{ k: 'divider', label: texts.common.text, t: 'text' }], hint: HINT },
  block: { tag: texts.sequence.blockTag, fields: BLOCK, extra: BranchAction, hint: HINT },
  branch: { tag: texts.sequence.branchTag, fields: [{ k: 'label', label: texts.sequence.condition, t: 'text' }], hint: HINT },
};

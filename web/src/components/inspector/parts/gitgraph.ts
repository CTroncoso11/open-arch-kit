import { KIND_LABEL } from '../../../spec/parts/gitgraph';
import { HEADING, LANG, LEGEND, type FieldDef } from '../fields';
import type { PartViews } from './types';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

const ID: FieldDef = { k: 'id', label: texts.field.id, t: 'id', half: true };
const TAG: FieldDef = { k: 'tag', label: texts.gitgraph.tagField, t: 'text', half: true };

const HINT = texts.gitgraph.hint;

export const gitgraphViews: PartViews = {
  root: {
    tag: texts.gitgraph.rootTag,
    fields: [
      ...HEADING,
      { k: 'mainBranch', label: texts.gitgraph.mainBranch, t: 'id', half: true },
      { k: 'direction', label: texts.field.direction, t: 'choice', options: { down: texts.gitgraph.vertical }, blank: texts.gitgraph.horizontal, half: true },
      LANG,
      LEGEND,
    ],
    hint: HINT,
  },
  commit: {
    tag: texts.gitgraph.commitTag,
    fields: [{ k: 'message', label: texts.gitgraph.message, t: 'text' }, ID, TAG, { k: 'kind', label: texts.field.kind, t: 'choice', options: KIND_LABEL, half: true }],
    hint: HINT,
  },
  merge: {
    tag: texts.gitgraph.mergeTag,
    fields: [{ k: 'name', label: texts.gitgraph.mergedBranch, t: 'ref' }, ID, TAG],
    hint: HINT,
    duplicable: false,
  },
  'cherry-pick': {
    tag: texts.gitgraph.cherryPickTag,
    fields: [{ k: 'id', label: texts.gitgraph.copiedCommit, t: 'ref', half: true }, TAG],
    hint: HINT,
    duplicable: false,
  },
  branch: {
    tag: texts.gitgraph.branchTag,
    fields: [{ k: 'name', label: texts.gitgraph.name, t: 'id' }],
    hint: texts.gitgraph.branchHint(HINT),
    duplicable: false,
  },
  checkout: {
    tag: texts.gitgraph.checkoutTag,
    fields: [{ k: 'name', label: texts.gitgraph.branch, t: 'ref' }],
    duplicable: false,
  },
};

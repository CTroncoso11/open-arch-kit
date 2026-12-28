import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';
import { HEADING, LANG } from '../fields';
import { SankeyEditor } from './SankeyEditor';
import { TopicEditor } from './TopicEditor';
import type { PartViews } from './types';

const { sankey, topic } = inspectorTexts();

export const sankeyViews: PartViews = {
  root: { tag: sankey.rootTag, fields: [...HEADING, LANG], extra: SankeyEditor, hint: sankey.hint },
  node: { tag: sankey.nodeTag, fields: [], extra: SankeyEditor, hint: sankey.hint, duplicable: false },
};

export const topicViews: PartViews = {
  root: { tag: topic.rootTag, fields: [...HEADING, LANG], extra: TopicEditor, hint: topic.hint },
  event: { tag: topic.eventTag, fields: [], extra: TopicEditor, hint: topic.hint },
  group: { tag: topic.groupTag, fields: [], extra: TopicEditor, hint: topic.hint },
};

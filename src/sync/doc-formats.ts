/** The text formats a document is written in; the room keeps it in `DOC_META.format`. Apart, so that who only needs the names does not load the merging. */
export const DOC_FORMATS = ['json', 'oak'] as const;
export type DocFormat = (typeof DOC_FORMATS)[number];

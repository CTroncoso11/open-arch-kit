/** What a diagram can be written as. */
export const CONVERT_TARGETS = ['json', 'oak', 'mermaid', 'sql'] as const;
export type ConvertTarget = (typeof CONVERT_TARGETS)[number];

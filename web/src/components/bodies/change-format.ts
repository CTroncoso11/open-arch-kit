import { readBody } from 'oak-format/engine/model/data/body/read.js';
import type { BodyNode } from 'oak-format/engine/model/data/body/types.js';
import type { Body, BodyFormat } from 'oak-format/engine/model/data/types.js';
import { BODY_STARTS, type BodyOp } from './commands';

/* What a body of one format is in another one. */

const TREES: readonly BodyFormat[] = ['json', 'xml', 'yaml', 'csv', 'form'];
const canTurn = (body: Body, format: BodyFormat): boolean => TREES.includes(body.format) && TREES.includes(format) && !('problem' in readBody(body));

/** What is written goes to the new format when it can be read; a body that nobody wrote yet starts again. */
export function formatOp(body: Body, format: BodyFormat): BodyOp {
  if (body.text === BODY_STARTS[body.format]) return { action: 'set', format, text: BODY_STARTS[format] };
  if (canTurn(body, format)) return { action: 'convert', format };
  return { action: 'set', format, ...(body.type === undefined ? {} : { type: null }) };
}

/** The body as it was before it went to other formats. */
export const backTo = ({ format, text, type }: Body): BodyOp => ({ action: 'set', format, text, type: type ?? null });

const isNested = ({ children }: BodyNode): boolean => children?.some((child) => child.children !== undefined) ?? false;

/** Whether the parts inside other parts lose their place: CSV has rows of cells, and a form one row of them. */
export function goesFlat(body: Body, format: BodyFormat): boolean {
  const view = readBody(body);
  if ('problem' in view || (format !== 'csv' && format !== 'form') || formatOp(body, format).action !== 'convert') return false;
  const { tree } = view;
  if (tree.kind !== 'list') return isNested(tree);
  return format === 'form' ? isNested(tree) : (tree.children ?? []).some((row) => row.kind === 'list' || isNested(row));
}

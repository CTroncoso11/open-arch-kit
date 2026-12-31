import type { Box, JsonObject } from 'oak-format/engine/model/model.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { shapeTextAlign, textStyleOf } from 'oak-format/engine/render/text-style.js';
import { currentDoc, currentResolved } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useTools, type TextEdit } from '../../store/tools';
import { groupLabelTexts, layOver, samePlace, TextMask, textsIn, type Inplace } from './inplace';
import { shapeEl } from './shape-dom';
import { turnedOf } from './turn';

const mask = new TextMask();

useTools.subscribe((s) => {
  if (!s.textEdit) mask.show();
});

const textOf = (shape: JsonObject | undefined): string => (typeof shape?.text === 'string' ? shape.text : '');

/** The shape's drawn box (or `fallback` before it is drawn), the editor over it, its rendered text hidden. */
function placeOver(svg: SVGSVGElement, id: string, fallback: Box): { box: Box; place: Inplace } | undefined {
  const doc = currentResolved();
  const shape = doc ? findShape(doc, id) : undefined;
  const g = shapeEl(svg, id) ?? null;
  const style = { ...shapeTextAlign(typeof shape?.kind === 'string' ? shape.kind : ''), ...textStyleOf(shape) };
  return layOver(svg, mask, { box: g ? turnedOf(g) : fallback, texts: groupLabelTexts(g, textOf(shape)), around: g ? textsIn(g) : [] }, style);
}

/** Opens the inline text editor of shape `id` exactly over `b` (diagram units). */
export function editShapeText(svg: SVGSVGElement, id: string, b: Box): boolean {
  const doc = currentDoc();
  const text = textOf(doc && findShape(doc, id));
  const over = placeOver(svg, id, b);
  if (!over) return false;
  useSelection.getState().select({ kind: 'shape', ids: [id] });
  useTools.getState().setTextEdit({ id, text, ...over });
  return true;
}

/** Keeps the open shape text editor over its shape after a pan, a zoom or a re-render. */
export function relayoutShapeText(svg: SVGSVGElement): void {
  const { textEdit, setTextEdit } = useTools.getState();
  if (!textEdit) return;
  const over = placeOver(svg, textEdit.id, textEdit.box);
  if (over && !samePlace(over, textEdit)) setTextEdit({ ...textEdit, ...over } satisfies TextEdit);
}

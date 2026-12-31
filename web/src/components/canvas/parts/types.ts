import type { Point } from 'oak-format/engine/model/model.js';
import type { PartEdit } from '../../../spec/parts/types';

export interface PartPress {
  /** JSON path of the pressed group. */
  path: string;
  group: SVGGElement;
  /** What part of the group was pressed (gesture defined, '' = body). */
  grip: string;
  p0: Point;
}

/** A running part drag; finish returns false when the document did not change (the caller then restores). */
export interface PartDrag {
  move: (p: Point, free: boolean, shift?: boolean) => void;
  finish: () => boolean;
  restore: () => void;
}

export interface PartGesture {
  /** Decides on pointerdown whether pressing `target` (at `p`) inside `group` may drag; undefined means "pan / click only". */
  grip: (group: SVGGElement, target: Element, p: Point) => string | undefined;
  start: (svg: SVGSVGElement, press: PartPress) => PartDrag | undefined;
  /** Draws extra handles over the selection into `layer` (panel only); a handle with data-path and data-grip starts `start` with that grip. */
  decorate?: (svg: SVGSVGElement, layer: SVGGElement, ids: readonly string[]) => void;
  /** Palette drop at `p`: moves the element just added (`made`) to where it was dropped; undefined keeps it where it is. */
  placeDrop?: (svg: SVGSVGElement, p: Point, made: PartEdit) => PartEdit | undefined;
  /** The drawn lines of the text of the piece at `path`, when they are not in its group as they are written. */
  textsOf?: (svg: SVGSVGElement, path: string, text: string) => SVGTextElement[];
  /** The piece whose text is at `p`, out of its group. */
  textAt?: (svg: SVGSVGElement, p: Point) => string | undefined;
  /** Click on `target`, before it selects what is there; true when it was handled. */
  click?: (target: Element) => boolean;
  /** Double-click on the drawing at `p`; true when it was handled. */
  doubleClick?: (svg: SVGSVGElement, target: Element, p: Point) => boolean;
}

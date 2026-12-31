/* What a drag moves and does not redraw goes on a `translate` after the transform that it already has. */

export const shifted = (transform: string | null, dx: number, dy: number): string => {
  const move = `translate(${dx} ${dy})`;
  return transform ? `${transform} ${move}` : move;
};

/** Puts back the transform that an element had before the drag. */
export function resetTransform(el: Element, transform: string | null): void {
  if (transform) el.setAttribute('transform', transform);
  else el.removeAttribute('transform');
}

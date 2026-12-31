const ZOOM_PER_PX = 0.002;
const LINE_PX = 16;

/** How much one turn of the wheel zooms: some browsers count it in lines or in pages of `pageHeight`. */
export function wheelFactor({ deltaMode, deltaY }: Pick<WheelEvent, 'deltaMode' | 'deltaY'>, pageHeight: number): number {
  const unit = deltaMode === 1 ? LINE_PX : deltaMode === 2 ? pageHeight : 1;
  return Math.exp(-deltaY * unit * ZOOM_PER_PX);
}

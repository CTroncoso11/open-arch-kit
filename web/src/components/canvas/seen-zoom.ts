import { useCanvas } from '../../store/canvas';
import { usePlayer } from './player/store';

/** The zoom of what is on screen: the drawing that plays, or the canvas. */
export function useSeenZoom(): number {
  const canvas = useCanvas((s) => s.zoom);
  return usePlayer((s) => s.zoom) ?? canvas;
}

export function toRealSize(): void {
  const { zoom, requestZoom } = useCanvas.getState();
  requestZoom(1 / (usePlayer.getState().zoom ?? zoom));
}

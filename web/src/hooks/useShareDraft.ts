import { useEffect } from 'react';
import type { Box } from 'oak-format/engine/model/model.js';
import { useGestures } from '../store/gestures';

/** Shows `value` live to the others over `box` (file coordinates) while this is mounted; no box shows nothing. */
export function useShareDraft(value: string, box: Box | undefined, field?: string): void {
  useEffect(() => {
    useGestures.getState().setDraft(box ? { box, value, ...(field === undefined ? {} : { field }) } : undefined);
  }, [value, box, field]);
  useEffect(() => () => useGestures.getState().setDraft(undefined), []);
}

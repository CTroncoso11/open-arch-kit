import { useEffect } from 'react';
import { api } from '../api/client';
import type { AgentViewEvent } from '../api/schemas';
import { seenNodeBoxes } from '../components/canvas/boxes';
import { activeCanvas } from '../components/canvas/registry';
import { unionBox } from 'oak-format/engine/model/edit/placement.js';
import { useCanvas } from '../store/canvas';
import { useDoc } from '../store/doc';
import { isCollabMode, useMode } from '../sync/mode';

/** Brings the elements `ids` into view; the whole drawing when none of them has a box (or no ids were given). */
export function focusView(ids: readonly string[]): void {
  const { nodeBoxes, groupBoxes, requestFit } = useCanvas.getState();
  const canvas = activeCanvas();
  const svg = canvas?.svg();
  const seen = svg ? seenNodeBoxes(svg) : nodeBoxes;
  const box = unionBox(ids.flatMap((id) => seen[id] ?? groupBoxes[id] ?? []));
  if (box && canvas && svg) {
    if (canvas.fitBox) canvas.fitBox(box);
    else canvas.reveal(box);
  } else requestFit();
}

export function applyAgentView(event: AgentViewEvent): void {
  if (event.file === useDoc.getState().file) focusView(event.ids);
}

/** Follows the agent's POST /api/agent/view: tabs showing that file fit their canvas to the given ids (file mode only). */
export function useAgentView(): void {
  const collab = useMode((s) => isCollabMode(s.mode));
  useEffect(() => (collab ? undefined : api.onAgentView(applyAgentView)), [collab]);
}

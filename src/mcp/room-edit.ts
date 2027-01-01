import * as Y from 'yjs';
import { isJsonObject, toJson, type CanvasOp } from '../canvas-ops.js';
import { noFileRefs } from '../diagram-ref.js';
import type { DocConnection } from '../cloud-client.js';
import { DOC_META, DOC_ROOT, docFormatOf, jsonSync, type JsonObject } from '../sync/json-yjs.js';
import { agentPreview, playFrames } from './agent-preview.js';
import { viewBoxes, type BoxesProvider } from './boxes.js';
import { serialize } from '../doc-text.js';
import { openText } from './all-problems.js';
import { checkDoc, runOps, type OpsOutcome } from './document.js';
import { issuesIn, type DrawingIssues } from './issues.js';

const sync = jsonSync(Y);
const AGENT_ORIGIN = 'agent';
const MAX_SELECTION = 200;

interface RoomEditOptions {
  /** Where the elements are drawn, for commands that need it and for the cursor. Default: a server render of the view. */
  boxes?: BoxesProvider;
  /** How long the drag preview of the agent lasts. Default AGENT_GESTURE_MS. */
  gestureMs?: number;
}

export const asObject = (data: unknown): JsonObject => {
  const json = toJson(data);
  if (!isJsonObject(json)) throw new Error('The document is not a JSON object.');
  return json;
};

/** What an edit of a room did. A document that did not change has only the reason, when a command gives one. */
interface RoomEdit extends DrawingIssues {
  id: string;
  changed: boolean;
  type?: string;
  title?: string;
  plays?: Awaited<ReturnType<typeof checkDoc>>['plays'];
  done?: OpsOutcome['done'];
  page?: string;
  detail?: string;
}

/**
 * Applies canvas ops to the room's diagram the way canvas_edit does to a file: same ops and commands, same validation.
 * Only what the ops changed goes to the room (a three-way merge from the state they were applied to), so edits people
 * make while the result is validated survive. The agent's cursor, selection, page and drag preview go out as awareness.
 */
export async function editRoom(
  conn: DocConnection,
  id: string,
  ops: readonly CanvasOp[],
  check: typeof checkDoc = checkDoc,
  options: RoomEditOptions = {},
): Promise<RoomEdit> {
  const boxes = options.boxes ?? viewBoxes;
  const format = docFormatOf(conn.doc.getMap(DOC_META));
  const name = `cloud:${id}`;
  const before = serialize(sync.readDoc(conn.doc), format);
  const current = openText(before, name, format);
  const { doc: next, touched, page, done, detail } = await runOps(current, ops, boxes);
  const told = detail === undefined ? {} : { detail };
  if (next.text === before) return { id, changed: false, ...told };
  const base = asObject(current.data);
  const { type, title, plays } = await check(next, noFileRefs);
  const json = asObject(next.data);
  const preview = await agentPreview(base, json, page, touched, boxes);
  conn.awareness.setLocalState({ ...conn.awareness.getLocalState(), selection: touched.slice(0, MAX_SELECTION), page: page ?? null, cursor: preview.cursor });
  await playFrames(preview.frames, (frame) => conn.awareness.setLocalStateField('gesture', frame), options.gestureMs);
  conn.doc.transact(() => sync.applyChanges(conn.doc.getMap(DOC_ROOT), base, json), AGENT_ORIGIN);
  await conn.flush();
  if (sync.restoreLost(conn.doc, AGENT_ORIGIN)) await conn.flush();
  if (preview.frames.length > 0) conn.awareness.setLocalStateField('gesture', null);
  return {
    id,
    changed: true,
    type,
    ...(title ? { title } : {}),
    ...(plays ? { plays } : {}),
    done,
    ...(page === undefined ? {} : { page }),
    ...told,
    ...(await issuesIn(next.data)),
  };
}

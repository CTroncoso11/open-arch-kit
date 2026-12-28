import { z } from 'zod';
import { AGENT_ID } from './agent-identity.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

/**
 * A canvas gesture in progress, shared live with the other people on the same drawing (Yjs awareness in collaborative
 * mode, POST /api/gesture in files mode). Ephemeral: it never touches the document; the release still writes it once.
 * Receivers redo the author's preview: `sets` change attributes of drawing elements, `shapes` are the author's overlay
 * marks (ghosts, wires, guides), `text` is a label being typed.
 */

/** Frames per second the author sends at most (one frame every this many ms, plus the final one). */
export const GESTURE_FRAME_MS = 33;
/** The author repeats its frame this often while it holds still, so receivers know it is still there. */
export const GESTURE_HEARTBEAT_MS = 1000;
/** A gesture without frames for this long is dropped by receivers (the author's tab closed or froze). */
export const GESTURE_STALE_MS = 3000;
/** A committed gesture stays drawn until the document change it wrote arrives (autosave and render), at most this long. */
export const GESTURE_HOLD_MS = 4000;
/** Upper bound of one encoded frame, in JSON characters. */
export const MAX_GESTURE_CHARS = 16_000;

const MAX_SETS = 64;
const MAX_TARGETS = 600;
const MAX_TEXT = 2000;
export const MAX_STEPS = 8;
export const MAX_KEY = 300;
export const MAX_VALUE = 4000;
export const MAX_SHAPES = 64;
export const MAX_CHILDREN = 16;
export const MAX_SHAPE_TEXT = 200;

export const PATCH_ATTRS = ['transform', 'd', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'points'] as const;
export const PatchAttrSchema = z.enum(PATCH_ATTRS);
export type PatchAttr = z.infer<typeof PatchAttrSchema>;

const ADDRESS_KINDS = ['path', 'id', 'index', 'comment'] as const;
export type AddressKind = (typeof ADDRESS_KINDS)[number];

/** [attribute that keys the anchor (data-…), first class of the anchor, its key, child steps down from it]. */
export const AddressSchema = z
  .tuple([z.enum(ADDRESS_KINDS), z.string().regex(/^[\w-]{0,40}$/), z.string().max(MAX_KEY)], z.number().int().min(0).max(10_000))
  .refine((a) => a.length <= 3 + MAX_STEPS, { error: () => serverTexts().gesture.pathTooDeep });
export type Address = z.infer<typeof AddressSchema>;

/** One attribute value for many elements; `add` appends it (after a space) to each element's own value. */
export const PatchSetSchema = z.object({
  attr: PatchAttrSchema,
  value: z.string().max(MAX_VALUE).nullable(),
  add: z.boolean(),
  at: z.array(AddressSchema).max(MAX_TARGETS),
});
export type PatchSet = z.infer<typeof PatchSetSchema>;

export const SHAPE_TAGS = ['rect', 'path', 'line', 'circle', 'ellipse', 'polyline', 'polygon', 'text', 'g'] as const;
export const SHAPE_ATTRS = ['x', 'y', 'width', 'height', 'rx', 'ry', 'd', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'points', 'transform', 'class', 'text-anchor'] as const;
const ShapeAttrSchema = z.enum(SHAPE_ATTRS);
export type ShapeAttr = z.infer<typeof ShapeAttrSchema>;
export const CLASS_VALUE = /^[\w -]{0,120}$/;

const ShapeLeafSchema = z.object({
  tag: z.enum(SHAPE_TAGS),
  attrs: z.partialRecord(ShapeAttrSchema, z.string().max(MAX_VALUE)).refine((a) => a.class === undefined || CLASS_VALUE.test(a.class), { error: () => serverTexts().gesture.invalidClass }),
  text: z.string().max(MAX_SHAPE_TEXT).optional(),
});
export const GestureShapeSchema = ShapeLeafSchema.extend({ children: z.array(ShapeLeafSchema).max(MAX_CHILDREN).optional() });
export type GestureShapeLeaf = z.infer<typeof ShapeLeafSchema>;
export type GestureShape = z.infer<typeof GestureShapeSchema>;

const finite = z.number().finite();
export const GestureTextSchema = z.object({
  box: z.object({ x: finite, y: finite, w: finite.min(0), h: finite.min(0) }),
  value: z.string().max(MAX_TEXT),
  /** What is typed when it is not the label itself (the id in the inspector). */
  field: z.string().max(40).optional(),
});
export type GestureText = z.infer<typeof GestureTextSchema>;

export const GESTURE_KINDS = ['drag', 'drop', 'next', 'type'] as const;
export type GestureKind = (typeof GESTURE_KINDS)[number];

export const GestureFrameSchema = z
  .object({
    /** Grows with every frame of the tab, across its gestures: older frames that arrive late are ignored. */
    seq: z.number().int().nonnegative(),
    page: z.string().max(200).nullable(),
    kind: z.enum(GESTURE_KINDS),
    sets: z.array(PatchSetSchema).max(MAX_SETS),
    shapes: z.array(GestureShapeSchema).max(MAX_SHAPES),
    text: GestureTextSchema.optional(),
    /** Last frame: `commit` (the document change follows) or `cancel` (it goes back). */
    end: z.enum(['commit', 'cancel']).optional(),
  })
  .refine((f) => f.sets.reduce((n, set) => n + set.at.length, 0) <= MAX_TARGETS && JSON.stringify(f).length <= MAX_GESTURE_CHARS, { error: () => serverTexts().gesture.tooBig });
export type GestureFrame = z.infer<typeof GestureFrameSchema>;

/** The frame when it is valid and small enough to relay, else undefined. */
export function boundGesture(raw: unknown): GestureFrame | undefined {
  const parsed = GestureFrameSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

/** What the other tabs on that file receive from POST /api/gesture, or from the agent. */
export const RelayedGestureSchema = z.object({
  clientId: z.string().min(1).max(100),
  file: z.string().max(1000),
  frame: GestureFrameSchema.nullable(),
});

/** What a files-mode tab sends to POST /api/gesture: the "agent" id is reserved for the server. */
export const GestureMessageSchema = RelayedGestureSchema.extend({
  clientId: z
    .string()
    .min(1)
    .max(100)
    .refine((id) => id !== AGENT_ID, { error: () => serverTexts().presence.reservedClient(AGENT_ID) }),
});
export type GestureMessage = z.infer<typeof RelayedGestureSchema>;

const sizeOf = (v: unknown): number => JSON.stringify(v).length + 1;

/**
 * Trims a frame to the limits of the schema and until it encodes within MAX_GESTURE_CHARS: the last targets go first,
 * then the last shapes, then the text; a preview that is cut short stays correct for what it keeps.
 */
export function fitGesture(frame: GestureFrame): GestureFrame {
  let left = MAX_TARGETS;
  const sets = frame.sets.slice(0, MAX_SETS).flatMap((set) => {
    const at = set.at.slice(0, Math.max(0, left));
    left -= at.length;
    return at.length > 0 ? [{ ...set, at }] : [];
  });
  const shapes = frame.shapes.slice(0, MAX_SHAPES);
  let size = JSON.stringify({ ...frame, sets, shapes }).length;
  if (size <= MAX_GESTURE_CHARS) return { ...frame, sets, shapes };
  while (size > MAX_GESTURE_CHARS && sets.length > 0) {
    const last = sets[sets.length - 1];
    const address = last?.at.pop();
    if (last && address !== undefined) size -= sizeOf(address);
    if (last && last.at.length === 0) {
      sets.pop();
      size -= sizeOf({ ...last, at: [] });
    }
  }
  while (size > MAX_GESTURE_CHARS && shapes.length > 0) size -= sizeOf(shapes.pop());
  const fitted: GestureFrame = { ...frame, sets, shapes };
  if (JSON.stringify(fitted).length <= MAX_GESTURE_CHARS) return fitted;
  return { seq: frame.seq, page: frame.page, kind: frame.kind, sets: [], shapes: [], ...(frame.end ? { end: frame.end } : {}) };
}

import { z } from 'zod';

const EXCALIDRAW_TYPES = ['excalidraw', 'excalidraw/clipboard'] as const;

/** Top level of a `.excalidraw` file or of Excalidraw's clipboard; elements are checked one by one later. */
export const ExcalidrawDocumentSchema = z
  .object({
    type: z.enum(EXCALIDRAW_TYPES),
    elements: z.array(z.unknown()).default([]),
  })
  .passthrough();

const BindingSchema = z.object({ elementId: z.string() }).passthrough().nullish();

const PointSchema = z.tuple([z.number(), z.number()]);

/** One element, lenient: only the fields the import reads, all optional except id and type. */
export const ExcalidrawElementSchema = z
  .object({
    id: z.string(),
    type: z.string(),
    x: z.number().default(0),
    y: z.number().default(0),
    width: z.number().default(0),
    height: z.number().default(0),
    angle: z.number().default(0),
    strokeColor: z.string().optional(),
    backgroundColor: z.string().optional(),
    strokeStyle: z.string().optional(),
    strokeWidth: z.number().optional(),
    link: z.string().nullish().catch(undefined),
    name: z.string().nullish().catch(undefined),
    isDeleted: z.boolean().optional(),
    groupIds: z.array(z.string()).default([]),
    text: z.string().optional(),
    originalText: z.string().optional(),
    containerId: z.string().nullish(),
    startBinding: BindingSchema,
    endBinding: BindingSchema,
    points: z.array(PointSchema).optional(),
    startArrowhead: z.string().nullish(),
    endArrowhead: z.string().nullish(),
  })
  .passthrough();
export type ExcalidrawElement = z.infer<typeof ExcalidrawElementSchema>;

export function isExcalidrawDocument(value: unknown): boolean {
  return ExcalidrawDocumentSchema.safeParse(value).success;
}

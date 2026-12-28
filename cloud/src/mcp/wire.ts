import { z } from 'zod';

/** What the server and the process that answers the apps tell each other. */
export const JobSchema = z.object({
  id: z.number(),
  request: z.object({ headers: z.record(z.string(), z.string()), body: z.string() }),
  caller: z.object({ publicUrl: z.string(), innerUrl: z.string(), ticket: z.string(), app: z.string(), scope: z.string() }),
});
export type Job = z.infer<typeof JobSchema>;

export const DoneSchema = z.object({ id: z.number(), reply: z.object({ status: z.number(), headers: z.record(z.string(), z.string()), body: z.string() }).optional() });
export type Done = z.infer<typeof DoneSchema>;
export type Reply = NonNullable<Done['reply']>;

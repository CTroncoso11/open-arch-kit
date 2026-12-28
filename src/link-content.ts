import { z } from 'zod';

/** Where the cloud server mounts its REST API. */
export const CLOUD_BASE = '/api/cloud';

export const linkContentPath = (token: string): string => `/links/${encodeURIComponent(token)}/content`;

/** What the page `/e/<token>` draws: the diagram as .oak text. This file is apart so that the page loads nothing more. */
export const LinkContentSchema = z.object({ title: z.string(), text: z.string() });
export type LinkContent = z.infer<typeof LinkContentSchema>;

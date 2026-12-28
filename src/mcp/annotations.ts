import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';

/** What a client tells the person before it runs a tool. All of them work on the diagrams of one account, not on the open web. */
export const READS: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
export const ADDS: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
export const CHANGES: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };

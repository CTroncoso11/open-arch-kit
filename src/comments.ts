import { z } from 'zod';
import { isJsonObject, type JsonValue } from './canvas-ops.js';
import { CommentSchema } from 'oak-format/engine/types.js';

export const CommentEntrySchema = z.object({
  path: z.string(),
  page: z.string().optional(),
  comment: CommentSchema,
});
export type CommentEntry = z.infer<typeof CommentEntrySchema>;

function commentsAt(owner: JsonValue | undefined, base: string, page: string | undefined): CommentEntry[] {
  const list = isJsonObject(owner) ? owner.comments : undefined;
  if (!Array.isArray(list)) return [];
  return list.flatMap((raw, i) => {
    const parsed = CommentSchema.safeParse(raw);
    return parsed.success ? [{ path: `${base}comments.${i}`, ...(page === undefined ? {} : { page }), comment: parsed.data }] : [];
  });
}

/** Every comment of a diagram or of each inline page of a pages document: unresolved first, then file order. */
export function listComments(root: JsonValue): CommentEntry[] {
  const pages = isJsonObject(root) && root.type === 'pages' && Array.isArray(root.pages) ? root.pages : [];
  const all = [
    ...commentsAt(root, '', undefined),
    ...pages.flatMap((p, i) => (isJsonObject(p) ? commentsAt(p.diagram, `pages.${i}.diagram.`, typeof p.id === 'string' ? p.id : undefined) : [])),
  ];
  return [...all.filter((e) => !e.comment.resolved), ...all.filter((e) => e.comment.resolved)];
}

const quote = (text: string): string => JSON.stringify(text);

/** One readable block per comment for the agent: where it is, who wrote it, its text and its replies. */
export function describeComment({ page, comment: c }: CommentEntry): string {
  const where = [page === undefined ? '' : `página ${page}`, c.on === undefined ? `en ${Math.round(c.x)},${Math.round(c.y)}` : `sobre ${c.on}`].filter(Boolean).join(' · ');
  const head = `- ${c.id} (${where})${c.resolved ? ' · resuelto' : ''}: ${c.by ?? 'anónimo'}${c.at ? ` (${c.at})` : ''}: ${quote(c.text)}`;
  const replies = c.replies.map((r) => `    ↳ ${r.by ?? 'anónimo'}${r.at ? ` (${r.at})` : ''}: ${quote(r.text)}`);
  return [head, ...replies].join('\n');
}

export function describeComments(entries: readonly CommentEntry[]): string {
  const open = entries.filter((e) => !e.comment.resolved).length;
  if (entries.length === 0) return 'Comentarios: (ninguno)';
  return [`Comentarios (${entries.length} · ${open} sin resolver):`, ...entries.map(describeComment)].join('\n');
}

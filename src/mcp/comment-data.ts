import type { listComments } from '../comments.js';

type CommentEntry = ReturnType<typeof listComments>[number];

export interface CommentData {
  id: string;
  page?: string;
  /** The element it is about; a comment without one has its point. */
  on?: string;
  x?: number;
  y?: number;
  resolved: boolean;
  by?: string;
  at?: string;
  text: string;
  replies: { by?: string; at?: string; text: string }[];
}

const signed = ({ by, at, text }: { by?: string | undefined; at?: string | undefined; text: string }): { by?: string; at?: string; text: string } => ({
  ...(by === undefined ? {} : { by }),
  ...(at === undefined ? {} : { at }),
  text,
});

/** A comment for an agent: where it is, who wrote it, its text and its replies. Without `by` nobody signed it. */
export function commentData({ page, comment }: CommentEntry): CommentData {
  const { id, on, x, y, resolved, replies } = comment;
  return {
    id,
    ...(page === undefined ? {} : { page }),
    ...(on === undefined ? { x: Math.round(x), y: Math.round(y) } : { on }),
    resolved,
    ...signed(comment),
    replies: replies.map(signed),
  };
}

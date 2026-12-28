import { z } from 'zod';
import { addComment, commentsOf, isObject, replyComment, setResolved, type JsonObject, type Point } from '../model/index.js';
import { isRefusal, resolveRef, targetRef } from './refs.js';
import { defineCommand, edited, refuse, type CommandCtx } from './types.js';
import { commandsTexts } from '../i18n/commands.js';

const CommentId = z.string().min(1).describe('Id del comentario (ver list_comments o canvas_state).');

function missingComment(doc: JsonObject, id: string): string | undefined {
  const ids = commentsOf(doc).map((c) => c.id);
  if (ids.includes(id)) return undefined;
  const t = commandsTexts().comments;
  return `${t.missing(id)} ${ids.length > 0 ? t.available(ids.join(', ')) : t.none}`;
}

/** Where a comment on `on` goes when no point is given: the top-right corner of its canvas box, else its pinned position. */
function anchorPoint(doc: JsonObject, on: string, ctx: CommandCtx): Point | undefined {
  const box = Object.hasOwn(ctx.boxes, on) ? ctx.boxes[on] : undefined;
  if (box) return { x: box.x + box.w, y: box.y };
  const pinned = isObject(doc.positions) ? doc.positions[on] : undefined;
  return isObject(pinned) && typeof pinned.x === 'number' && typeof pinned.y === 'number' ? { x: pinned.x, y: pinned.y } : undefined;
}

const reply = (doc: JsonObject, id: string, text: string, ctx: CommandCtx): JsonObject => replyComment(doc, id, { by: ctx.author.name, at: ctx.now, text });

export const startThreadCommand = defineCommand({
  name: 'start_thread',
  title: 'Abrir un hilo',
  description:
    'Fija un comentario nuevo sobre un elemento (on) o en un punto (x, y) del diagrama. Sirve para dejar preguntas o avisos; no se dibuja al exportar. Un solo paso deshacible.',
  args: z.object({
    text: z.string().min(1).describe('Texto del comentario.'),
    on: z.string().min(1).optional().describe('Id del elemento al que se pega (nodo, zona, tarea, forma…).'),
    x: z.number().optional().describe('Punto del comentario (px) si no va sobre un elemento.'),
    y: z.number().optional(),
  }),
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, args, ctx) {
    const anchor = args.on === undefined ? undefined : resolveRef(doc, args.on);
    if (anchor && isRefusal(anchor)) return refuse(anchor.refused);
    const on = anchor ? targetRef(doc, anchor) : undefined;
    if (anchor && (anchor.kind === 'edge' || anchor.kind === 'comment' || (anchor.kind === 'part' && anchor.id === undefined))) {
      return refuse(`start_thread: ${commandsTexts().comments.needsId(args.on ?? '')}`);
    }
    const near = on === undefined ? undefined : anchorPoint(doc, on, ctx);
    const x = args.x ?? near?.x ?? (on === undefined ? undefined : 0);
    const y = args.y ?? near?.y ?? (on === undefined ? undefined : 0);
    if (x === undefined || y === undefined) return refuse(`start_thread: ${commandsTexts().comments.needsAnchor}`);
    const made = addComment(doc, { at: { x, y }, ...(on === undefined ? {} : { on }), by: ctx.author.name, when: ctx.now, text: args.text });
    return { doc: made.doc, touched: [made.id], summary: commandsTexts().comments.opened(made.id, on) };
  },
});

export const replyCommentCommand = defineCommand({
  name: 'reply_comment',
  title: 'Responder un comentario',
  description: 'Agrega una respuesta a un comentario del diagrama y, con resolve, lo marca resuelto. Un solo paso deshacible.',
  args: z.object({
    id: CommentId,
    text: z.string().min(1).describe('Texto de la respuesta.'),
    resolve: z.boolean().optional().describe('Marcar el comentario como resuelto (default false).'),
  }),
  scope: 'diagram',
  run(doc, { id, text, resolve }, ctx) {
    const missing = missingComment(doc, id);
    if (missing) return refuse(missing);
    const replied = reply(doc, id, text, ctx);
    const next = resolve ? setResolved(replied, id, true) : replied;
    return edited(doc, next, [id], commandsTexts().comments.replied(id, resolve === true));
  },
});

export const resolveThreadCommand = defineCommand({
  name: 'resolve_thread',
  title: 'Resolver o reabrir un hilo',
  description: 'Marca un comentario como resuelto (o, con reopen, lo vuelve a abrir), con una respuesta opcional. Un solo paso deshacible.',
  args: z.object({
    id: CommentId,
    reopen: z.boolean().optional().describe('Reabrir en vez de resolver (default false).'),
    text: z.string().min(1).optional().describe('Respuesta a dejar en el hilo (opcional).'),
  }),
  scope: 'diagram',
  run(doc, { id, reopen, text }, ctx) {
    const missing = missingComment(doc, id);
    if (missing) return refuse(missing);
    const resolved = !(reopen ?? false);
    const replied = text === undefined ? doc : reply(doc, id, text, ctx);
    const t = commandsTexts().comments;
    return edited(doc, setResolved(replied, id, resolved), [id], resolved ? t.resolved(id) : t.reopened(id));
  },
});

export const COMMENT_COMMANDS = [startThreadCommand, replyCommentCommand, resolveThreadCommand];

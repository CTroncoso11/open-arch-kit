import type { FastifyReply, FastifyRequest } from 'fastify';
import { remoteMcpTexts } from '../../../src/i18n/remote-mcp.js';
import { speakIn, visitorLang } from '../../../src/i18n/request-lang.js';

const STYLE = `:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:light-dark(#f7f2ec,#15120f);color:light-dark(#1e1a16,#f6f3ef);font:16px/1.5 Lato,"Segoe UI",Arial,sans-serif}
main{max-width:26rem;margin:1.5rem;padding:1.75rem;border-radius:1.25rem;background:light-dark(#fff,#211c17)}h1{margin:0 0 .5rem;font-size:1.25rem}p{margin:0}`;

type Texts = ReturnType<typeof remoteMcpTexts>['failure'];
export type Failure = (texts: Texts) => string;

/** What a person reads when the app that sent them is not right. It has only texts of ours: nothing of what the app sent. */
export function failurePage(req: FastifyRequest, res: FastifyReply, status: number, reason: Failure): void {
  const lang = visitorLang(req);
  const texts = speakIn(lang, () => remoteMcpTexts().failure);
  res
    .status(status)
    .type('text/html; charset=utf-8')
    .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
    .send(
      `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Oak</title><style>${STYLE}</style></head><body><main><h1>${texts.title}</h1><p>${reason(texts)}</p></main></body></html>`,
    );
}

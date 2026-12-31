import type { FastifyRequest, onRequestHookHandler } from 'fastify';
import { isGoneRoute } from '../../src/gone-routes.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { pathOf, queryOf } from './http.js';

const GONE_EXPORT = /^\/api\/cloud\/docs\/[^/]+\/export$/;

function isGone(req: FastifyRequest): boolean {
  const path = pathOf(req);
  return isGoneRoute(path) || path === '/api/assist' || (GONE_EXPORT.test(path) && queryOf(req.url).get('format') === 'svg');
}

/** Tells an editor of an older version to reload the page. */
export const goneRoutes: onRequestHookHandler = (req, reply, done) => {
  if (!isGone(req)) return done();
  reply.status(410).header('cache-control', 'no-store').send({ error: panelTexts().preview.newVersion });
};

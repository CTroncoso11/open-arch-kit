import type { onRequestHookHandler } from 'fastify';
import { isGoneRoute } from '../../src/gone-routes.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

const GONE_EXPORT = /^\/api\/cloud\/docs\/[^/]+\/export$/;

function isGone(path: string): boolean {
  const { pathname, searchParams } = new URL(path, 'http://localhost');
  return isGoneRoute(pathname) || pathname === '/api/assist' || (GONE_EXPORT.test(pathname) && searchParams.get('format') === 'svg');
}

/** Tells an editor of an older version to reload the page. */
export const goneRoutes: onRequestHookHandler = (req, reply, done) => {
  if (!isGone(req.url)) return done();
  reply.status(410).header('cache-control', 'no-store').send({ error: panelTexts().preview.newVersion });
};

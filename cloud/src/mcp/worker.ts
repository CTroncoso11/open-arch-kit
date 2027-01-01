import '../../../src/i18n/speak-english.js';
import { limitDrawings } from '../../../src/mcp/draw-limit.js';
import { answerRemote } from '../../../src/mcp/remote.js';
import { lookWithoutBrowser } from './look.js';
import { JobSchema, type Done } from './wire.js';

/** About 400 MB and 20 s in the server, of the 768 MB and 30 s that a request has. */
const MAX_PIECES = 5000;
limitDrawings(MAX_PIECES);

/** The process that answers the apps: it draws here, so the people who edit do not wait, and it can be ended if it takes long. */
const tell = (done: Done): void => void process.send?.(done);

process.on('message', (message: unknown) => {
  const { id, request, caller } = JobSchema.parse(message);
  answerRemote(request, caller, lookWithoutBrowser).then(
    (reply) => tell({ id, reply }),
    // Only the kind of failure: its text can have what the person draws.
    (err: unknown) => {
      console.error(`mcp: ${err instanceof Error ? err.name : 'error'}`);
      tell({ id });
    },
  );
});
process.on('disconnect', () => process.exit(0));

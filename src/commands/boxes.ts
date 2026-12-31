import type { Box, JsonObject } from '../model/index.js';
import { commandByName } from './registry.js';
import { runCommand, type CommandCall } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

/** Where the elements of a page of a file are drawn. It draws the page to know it, which is slow. */
type DrawBoxes = (file: JsonObject, page: string | undefined) => Promise<Record<string, Box>>;

type Boxes = Record<string, Box>;

interface Drawn {
  file: JsonObject;
  page: string | undefined;
  boxes: Boxes;
}

const NO_BOXES = 'The boxes are not drawn yet';

/** Boxes that nobody drew yet: they only tell when a command wants to read them, and stop it there. */
function unread(wanted: () => void): Boxes {
  const stop = (): never => {
    wanted();
    throw new Error(NO_BOXES);
  };
  return new Proxy<Boxes>(Object.create(null) as Boxes, { get: stop, has: stop, ownKeys: stop, getOwnPropertyDescriptor: stop });
}

const frozen = (boxes: Boxes): Boxes => Object.freeze(Object.fromEntries(Object.entries(boxes).map(([id, box]) => [id, Object.freeze({ ...box })])));

/**
 * Runs the commands of one batch, and draws only when one of them really reads the boxes. A command changes nothing
 * outside its result, so the one that asks for them starts again with them. They are used again only for the same file
 * object and page: any change makes another object, and old boxes would put things in a wrong place.
 */
export function commandRunner(draw: DrawBoxes): (file: JsonObject, call: CommandCall, ctx: Omit<CommandCtx, 'boxes'>) => Promise<CommandResult> {
  let last: Drawn | undefined;
  return async (file, call, ctx) => {
    const run = (boxes: Boxes): CommandResult => runCommand(file, call, { ...ctx, boxes });
    if (!commandByName(call.name)?.needs?.boxes) return run({});
    if (last?.file !== file || last.page !== call.page) {
      let isWanted = false;
      try {
        const result = run(unread(() => (isWanted = true)));
        if (!isWanted) return result;
      } catch (err) {
        if (!isWanted) throw err;
      }
      last = { file, page: call.page, boxes: frozen(await draw(file, call.page)) };
    }
    return run(last.boxes);
  };
}

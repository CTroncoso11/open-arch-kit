import type { Selection } from '../../store/selected';

/** A press of the main button, or of one finger, that came up on the piece where it went down, with no drag, no key, no tool and nothing playing. */
export interface PiecePress {
  /** What was selected before the press selected its piece. */
  before: Selection;
  pressed: Selection;
}

function channel<A extends unknown[]>(): { say: (...args: A) => void; on: (listener: (...args: A) => void) => () => void } {
  const listeners = new Set<(...args: A) => void>();
  return {
    say: (...args) => {
      for (const listener of listeners) listener(...args);
    },
    on: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const presses = channel<[press: PiecePress]>();
export const sayPiecePress = presses.say;
/** Calls `listener` on each real press of the drawing. A selection that changes in another way is not one. */
export const onPiecePress = presses.on;

const doubles = channel<[]>();
export const sayDoublePress = doubles.say;
/** Calls `listener` when the last two presses were a double one, however slow, before the drawing answers to it. */
export const onDoublePress = doubles.on;

// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';
import { usePresence } from '../store/presence';
import { bindPresence } from './presence';
import { bindTextCursors, useTextCursors } from './text-cursors';

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

it('the frames of a drag of somebody do not draw the people again, and a new selection does', () => {
  const [mine, theirs] = [new awarenessProtocol.Awareness(new Y.Doc()), new awarenessProtocol.Awareness(new Y.Doc())];
  const tell = (): void => awarenessProtocol.applyAwarenessUpdate(mine, awarenessProtocol.encodeAwarenessUpdate(theirs, [theirs.clientID]), 'room');
  const user = { id: 'u2', name: 'Beto', color: '#c2255c' };
  theirs.setLocalState({ user, selection: ['a'], page: null });
  tell();
  stops.push(bindPresence(mine, 'doc'), bindTextCursors(mine, mine.doc, 'oak', 'doc'));
  const seen = (): string[] | undefined => usePresence.getState().peers[String(theirs.clientID)]?.selection;
  expect(seen()).toEqual(['a']);
  let draws = 0;
  stops.push(
    usePresence.subscribe(() => (draws += 1)),
    useTextCursors.subscribe(() => (draws += 1)),
  );
  for (let i = 0; i < 50; i++) {
    theirs.setLocalState({ user, selection: ['a'], page: null, gesture: { kind: 'move', x: i } });
    tell();
  }
  expect(draws).toBe(0);
  theirs.setLocalState({ user, selection: ['b'], page: null });
  tell();
  expect(seen()).toEqual(['b']);
  awarenessProtocol.removeAwarenessStates(mine, [theirs.clientID], 'gone');
  expect(seen()).toBeUndefined();
  mine.destroy();
  theirs.destroy();
});

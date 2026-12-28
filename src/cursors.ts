import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import type { Box, Point } from 'oak-format/engine/model/model.js';

/**
 * The pointers of the people in a room travel on their own channel of the sync socket, apart from the awareness: a few
 * bytes per move, with the author's clock so the others can replay the movement as it was. A lost or late one does not
 * matter, the next one replaces it.
 *
 * Browser to server: `[4, POINT, sample]` or `[4, VIEW, x, y, w, h]`. Server to browser: `[4, sample, sample, …]`.
 */
export const MESSAGE_CURSOR = 4;

const POINT = 0;
const VIEW = 1;

/** move: on its way; rest: it stopped here; gone: off the drawing. */
export type CursorState = 'move' | 'rest' | 'gone';
const STATES: readonly CursorState[] = ['move', 'rest', 'gone'];

export interface CursorSample extends Point {
  /** Awareness client id of the tab. */
  client: number;
  state: CursorState;
  /** Milliseconds on the clock of the author's tab. */
  t: number;
}

export type CursorMessage = { kind: 'point'; sample: CursorSample } | { kind: 'view'; view: Box };

/** Coordinates travel in tenths of a diagram unit. */
const SCALE = 10;
const MAX_COORD = 1e8;

/** How long to gather before sending again: `people` receivers cost `people` sends, so the more there are the longer it is. */
export const pace = (people: number, min: number, max: number): number => Math.max(min, Math.min(max, people * 3));

const writeCoord = (encoder: encoding.Encoder, v: number): void => encoding.writeVarInt(encoder, Math.round(Math.max(-MAX_COORD, Math.min(MAX_COORD, v)) * SCALE));

/** A long run of padding bytes reads as Infinity or NaN, and writing those again never ends. */
export function readUint(decoder: decoding.Decoder): number {
  const n = decoding.readVarUint(decoder);
  if (!Number.isSafeInteger(n)) throw new Error('number out of range');
  return n;
}

function readCoord(decoder: decoding.Decoder): number {
  if (!decoding.hasContent(decoder)) throw new Error('truncated cursor');
  const v = decoding.readVarInt(decoder) / SCALE;
  if (!(Math.abs(v) <= MAX_COORD)) throw new Error('cursor out of range');
  return v;
}

function writeSample(encoder: encoding.Encoder, s: CursorSample): void {
  encoding.writeVarUint(encoder, s.client);
  encoding.writeVarUint(encoder, STATES.indexOf(s.state));
  encoding.writeVarUint(encoder, s.t);
  writeCoord(encoder, s.x);
  writeCoord(encoder, s.y);
}

function readSample(decoder: decoding.Decoder): CursorSample {
  const client = readUint(decoder);
  const state = STATES[decoding.readVarUint(decoder)];
  if (!state) throw new Error('unknown cursor state');
  return { client, state, t: readUint(decoder), x: readCoord(decoder), y: readCoord(decoder) };
}

function bytes(write: (encoder: encoding.Encoder) => void): Uint8Array {
  const encoder = encoding.createEncoder();
  write(encoder);
  return encoding.toUint8Array(encoder);
}

export const pointMessage = (sample: CursorSample): Uint8Array =>
  bytes((e) => {
    encoding.writeVarUint(e, MESSAGE_CURSOR);
    encoding.writeVarUint(e, POINT);
    writeSample(e, sample);
  });

export const viewMessage = (view: Box): Uint8Array =>
  bytes((e) => {
    encoding.writeVarUint(e, MESSAGE_CURSOR);
    encoding.writeVarUint(e, VIEW);
    for (const v of [view.x, view.y, view.w, view.h]) writeCoord(e, v);
  });

/** One sample as it goes inside a message to a browser, so many receivers share the work. */
export const encodeSample = (sample: CursorSample): Uint8Array => bytes((e) => writeSample(e, sample));

export function samplesMessage(encoded: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(encoded.reduce((n, b) => n + b.length, 1));
  out[0] = MESSAGE_CURSOR;
  let at = 1;
  for (const b of encoded) {
    out.set(b, at);
    at += b.length;
  }
  return out;
}

/** What a browser sent, without the message type. Throws when it does not decode. */
export function readCursorMessage(body: Uint8Array): CursorMessage {
  const decoder = decoding.createDecoder(body);
  const kind = decoding.readVarUint(decoder);
  if (kind === POINT) return { kind: 'point', sample: readSample(decoder) };
  if (kind !== VIEW) throw new Error('unknown cursor message');
  const view = { x: readCoord(decoder), y: readCoord(decoder), w: readCoord(decoder), h: readCoord(decoder) };
  if (view.w < 0 || view.h < 0) throw new Error('view with a negative size');
  return { kind: 'view', view };
}

/** The samples the server sent, without the message type. Throws when they do not decode. */
export function readSamples(body: Uint8Array): CursorSample[] {
  const decoder = decoding.createDecoder(body);
  const out: CursorSample[] = [];
  while (decoding.hasContent(decoder)) out.push(readSample(decoder));
  return out;
}

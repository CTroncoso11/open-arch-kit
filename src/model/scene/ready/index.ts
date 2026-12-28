import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import type { ReadyTexts } from '../../../i18n/ready.js';
import type { MotionDefinition, PacketDefinition } from 'oak-format/engine/model/scene/data.js';

export type { ReadyTexts };

export interface ReadyPiece {
  id: string;
  title: string;
  x: number;
  y: number;
}

export interface ReadyLink {
  from: string;
  to: string;
}

export interface ReadyDrawing {
  pieces: ReadyPiece[];
  links: ReadyLink[];
}

export interface ReadyMissing {
  missing: { from: string; to: string }[];
}

export interface ReadyResult {
  colors?: never;
  motions: Record<string, MotionDefinition>;
  packets: Record<string, PacketDefinition>;
  steps: AnimateStep[];
  format: 2 | 3;
}

export type ReadyBuild = ReadyResult | ReadyMissing;
export type ReadyRoles = Record<string, string>;

export interface ReadyRole {
  id: string;
  optional?: boolean;
}

export interface ReadyKnob {
  min: number;
  max: number;
  start: number;
}

/** A result without steps says that a role has no box of its own. */
export type ReadyBuilder = (drawing: ReadyDrawing, roles: ReadyRoles, knob: number | undefined, texts: ReadyTexts) => ReadyBuild;

export interface ReadyRoleSpec {
  id: string;
  roles: readonly ReadyRole[];
}

export interface ReadySpec extends ReadyRoleSpec {
  knob?: ReadyKnob;
  build: ReadyBuilder;
}

export const isMissing = (result: ReadyBuild): result is ReadyMissing => 'missing' in result;

export { READY_ARROWS, READY_LOOKS, READY_MOTIONS, playAction, sendAction, setAction } from './motions.js';
export type { MotionSuit, ReadyMotion } from './motions.js';
export { READY_PACKETS, READY_METHODS, READY_STATUS, READY_ENDPOINTS, buildResult, endpointSteps, httpPacket, missingLinks, toneOf } from './http.js';
export type { ReadyEndpointId, ReadyStatus } from './http.js';
export { CHAIN_EFFECTS, CHAIN_ORDERS, chain, way } from './chain.js';
export type { ChainEffect, ChainOptions, ChainOrder } from './chain.js';
export { READY_SCENES } from './scenes.js';
export { READY_CASES, suggestRoles } from './cases.js';

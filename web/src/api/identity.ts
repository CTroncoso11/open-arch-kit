import { z } from 'zod';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { KEYS } from '../store/browser-storage';

/** Distinct hues, all with white text above 4.5:1; none near the canvas selection green or the agent's color. */
export const PRESENCE_COLORS = ['#c2255c', '#862e9c', '#5f3dc4', '#364fc7', '#1864ab', '#0b7285', '#087f5b', '#c92a2a'] as const;
export const AGENT_CLIENT_ID = 'agent';
export const MAX_NAME = 40;
export const IDENTITY_KEY = KEYS.identity;

export interface Identity {
  name: string;
  color: string;
}

const IdentitySchema = z.object({ name: z.string().trim().min(1).max(MAX_NAME), color: z.string().regex(/^#[0-9a-f]{6}$/i) });

export function colorFor(id: string): string {
  let h = 5381;
  for (const ch of id) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return PRESENCE_COLORS[h % PRESENCE_COLORS.length] ?? PRESENCE_COLORS[0];
}

export const guestName = (random: () => number = Math.random): string => panelTexts().identity.guest(1 + Math.floor(random() * 99));

/** True for the name a first visit gets (guestName), not one the person chose. */
export const isGuestName = (name: string): boolean => /^(Invitado|Guest) \d+$/.test(name);

/** Trimmed, single-spaced and cut to MAX_NAME; empty when nothing is left. */
export const cleanName = (raw: string): string => raw.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME).trim();

/** "Ana Pérez" → "AP", "Invitado 42" → "42", "Claude" → "CL". */
export function initials(name: string): string {
  const words = cleanName(name).split(' ').filter(Boolean);
  const [first = '', second] = words;
  if (second && /^\d+$/.test(second)) return second.slice(0, 2);
  return (second ? `${first.charAt(0)}${second.charAt(0)}` : first.slice(0, 2)).toUpperCase();
}

/** The browser's localStorage; undefined where there is none (tests outside a DOM) or the browser refuses it. */
export function browserStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** This browser's name and color: kept in storage; the first visit gets a guest name and a color from `seed`. */
export function loadIdentity(storage: Storage | undefined, seed: string): Identity {
  let raw: unknown;
  try {
    raw = JSON.parse(storage?.getItem(IDENTITY_KEY) ?? 'null');
  } catch {
    raw = null;
  }
  const stored = IdentitySchema.safeParse(raw);
  if (stored.success) return stored.data;
  const fresh: Identity = { name: guestName(), color: colorFor(seed) };
  saveIdentity(storage, fresh);
  return fresh;
}

export function saveIdentity(storage: Storage | undefined, identity: Identity): void {
  try {
    storage?.setItem(IDENTITY_KEY, JSON.stringify(identity));
  } catch {
    return;
  }
}

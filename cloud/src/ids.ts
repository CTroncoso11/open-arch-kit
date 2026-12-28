import { randomBytes } from 'node:crypto';

/** A random url-safe id; `bytes` of entropy. */
export const newId = (bytes = 12): string => randomBytes(bytes).toString('base64url');
export const newToken = (): string => newId(32);

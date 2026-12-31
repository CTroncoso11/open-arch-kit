import { pkgHash } from '../cloud/route';

/** The whole address of a package, to send it to somebody. */
export const shareLink = (owner: string, name: string, version?: number, linkKey?: string): string => new URL(pkgHash(owner, name, version, linkKey), location.href).href;

/** What a server drew or listed before the browser did it: only an editor open since then still asks for it. */
const GONE = /^\/api\/(preview|convert|export|export\/formats|vocab|sprite|icons|icon-libs|icon-lib|templates|starter)$/;

export const isGoneRoute = (pathname: string): boolean => GONE.test(pathname);

/** What was kept at `key`, on this computer or in this tab; undefined when there is nothing or it cannot be read. */
export function readKept(key: string): unknown {
  try {
    const raw = localStorage.getItem(key) ?? sessionStorage.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** Whether what is at `key` is kept on this computer, and not only in this tab. */
export function isKept(key: string): boolean {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

/** Keeps `value` on this computer (`remember`) or in this tab, and never in both; undefined deletes it. False when it does not fit. */
export function writeKept(key: string, value: unknown, remember: boolean): boolean {
  try {
    const [keep, drop] = remember ? [localStorage, sessionStorage] : [sessionStorage, localStorage];
    drop.removeItem(key);
    if (value === undefined) keep.removeItem(key);
    else keep.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

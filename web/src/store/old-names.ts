const OLD = 'dk-';
/** One key for every service, and settings of another shape: neither fits what the assistant keeps now. */
const DROPPED: readonly string[] = ['dk-assist', 'dk-assist-key'];

/** Moves what the browser kept under the product's old name to the new one; what the new name already holds wins. */
export function moveOldNames(storage: Storage): void {
  for (const old of Object.keys(storage).filter((key) => key.startsWith(OLD))) {
    const value = storage.getItem(old);
    const key = `oak-${old.slice(OLD.length)}`;
    if (value !== null && !DROPPED.includes(old) && storage.getItem(key) === null) storage.setItem(key, value);
    storage.removeItem(old);
  }
}

try {
  moveOldNames(localStorage);
  moveOldNames(sessionStorage);
} catch {
  // Storage is blocked or full: the panel starts with its defaults.
}

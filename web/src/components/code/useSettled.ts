import { useEffect, useState } from 'react';

const WAIT_MS = 250;
/** A shorter text is read whole between two keys. */
const LONG = 20_000;

/** The text, or in a long one what it was at the last pause: what reads all of it does not slow the letters down. */
export function useSettled(text: string): string {
  const [settled, setSettled] = useState(text);
  const isLong = text.length > LONG;
  useEffect(() => {
    if (!isLong || settled === text) return;
    const timer = setTimeout(() => setSettled(text), WAIT_MS);
    return () => clearTimeout(timer);
  }, [isLong, settled, text]);
  return isLong ? settled : text;
}

import { useEffect, useState } from 'react';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { cloud } from '../../../api/cloud';
import { errorText } from '../../../api/errors';

/** What the server answered for a version. */
export type Held = { content: JsonObject; error?: undefined } | { content?: undefined; error: string };

/** The content of a version, undefined while it loads. A version never changes, so each one is asked for once. */
export function useContent(docId: string, id: string | undefined): { held: Held | undefined; retry: () => void } {
  const [all, setAll] = useState<Record<string, Held>>({});
  const held = id === undefined ? undefined : all[id];
  const isMissing = held === undefined;

  useEffect(() => {
    if (id === undefined || !isMissing) return;
    let alive = true;
    const keep = (answer: Held): void => {
      if (alive) setAll((now) => ({ ...now, [id]: answer }));
    };
    cloud.version(docId, id).then(
      (content) => keep({ content }),
      (err: unknown) => keep({ error: errorText(err) }),
    );
    return () => {
      alive = false;
    };
  }, [docId, id, isMissing]);

  const retry = (): void => setAll(({ [id ?? '']: _failed, ...rest }) => rest);
  return { held, retry };
}

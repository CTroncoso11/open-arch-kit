import { useCallback, useState } from 'react';
import { errorText } from '../../api/errors';

export interface Action {
  busy: boolean;
  error: string;
  setError: (error: string) => void;
  /** Runs `fn` with busy on and the last error cleared; a failure becomes `error`. Resolves true when `fn` worked. */
  run: (fn: () => Promise<void>) => Promise<boolean>;
}

/** The busy flag and the error line of a dialog that calls the server. */
export function useAction(): Action {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(async (fn: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

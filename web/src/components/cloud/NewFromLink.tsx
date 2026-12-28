import { useEffect, useRef, useState } from 'react';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { errorText } from '../../api/errors';
import { BUSY } from '../ui/Busy';
import { Failure } from './Failure';
import { BadTextError, createFromText, rememberNewText, takeNewText } from './new-text';
import { HOME_HASH, navigate } from './route';
import { endedSession } from './state';

/** Makes the diagram of the link that waits, once, and goes to it; the list when nothing waits. */
export function NewFromLink() {
  const taken = useRef<string | undefined>(undefined);
  const [failure, setFailure] = useState<Error | undefined>(undefined);

  const make = async (text: string): Promise<void> => {
    setFailure(undefined);
    try {
      await createFromText(text);
    } catch (err) {
      if (endedSession(err)) rememberNewText(text);
      else setFailure(err instanceof BadTextError ? err : new Error(collabTexts().app.newFailed(errorText(err))));
    }
  };

  useEffect(() => {
    const text = takeNewText();
    if (text !== undefined) {
      taken.current = text;
      void make(text);
    } else if (taken.current === undefined) navigate(HOME_HASH, true);
  }, []);

  if (!failure) return BUSY;
  const text = taken.current;
  return <Failure message={failure.message} onRetry={failure instanceof BadTextError || text === undefined ? undefined : () => void make(text)} />;
}

import { useEffect } from 'react';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { useUi } from '../../store/ui';

/** While someone writes with the keyboard of a phone, the panel and the drawing share what is left over it. */
export function useWritingRoom(isWriting: boolean): void {
  const covered = useKeyboardHeight();
  const keyboard = isWriting ? covered : 0;
  useEffect(() => {
    useUi.setState({ keyboard });
  }, [keyboard]);
  useEffect(
    () => () => {
      useUi.setState({ keyboard: 0 });
    },
    [],
  );
}

import { useEffect, useState } from 'react';

/** The bars of a browser also change the visible height; a keyboard takes more than this. */
const KEYBOARD_MIN = 90;

/** How much of the bottom of the window the keyboard of the phone covers. */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const measure = (): void => {
      if (view.scale > 1.01) return;
      const covered = Math.round(window.innerHeight - view.height - view.offsetTop);
      setHeight(covered > KEYBOARD_MIN ? covered : 0);
    };
    measure();
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
    return () => {
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
    };
  }, []);
  return height;
}

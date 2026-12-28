import { useEffect, useLayoutEffect, useRef, type RefObject, type UIEvent } from 'react';

/** So near the end that the person is still reading it. */
const NEAR = 32;

interface FollowEnd<T extends HTMLElement> {
  box: RefObject<T | null>;
  onScroll: (e: UIEvent<T>) => void;
  /** Goes to the end again, also when the person had gone up. */
  follow: () => void;
}

/** Keeps the end of a list in sight while `content` grows, unless the person went up to read. */
export function useFollowEnd<T extends HTMLElement>(content: unknown): FollowEnd<T> {
  const box = useRef<T>(null);
  const isFollowing = useRef(true);
  const toEnd = (): void => {
    if (box.current && isFollowing.current) box.current.scrollTop = box.current.scrollHeight;
  };
  useLayoutEffect(toEnd, [content]);
  // The keyboard of a phone and the images of the request leave the list less room.
  useEffect(() => {
    if (!box.current || typeof ResizeObserver !== 'function') return;
    const sizes = new ResizeObserver(toEnd);
    sizes.observe(box.current);
    return () => sizes.disconnect();
  }, []);
  return {
    box,
    onScroll: ({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
      isFollowing.current = scrollHeight - scrollTop - clientHeight <= NEAR;
    },
    follow: () => {
      isFollowing.current = true;
    },
  };
}

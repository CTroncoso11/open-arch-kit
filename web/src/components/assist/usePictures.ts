import { useRef, useState, type DragEvent, type HTMLAttributes } from 'react';
import type { ImagePart } from '../../../../src/assist/chat.ts';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { PICTURES_MAX, readPictures } from './pictures';

export interface Pictures {
  list: readonly ImagePart[];
  isReading: boolean;
  /** What to tell about the last files. */
  problems: readonly string[];
  add: (files: readonly File[]) => Promise<void>;
  remove: (index: number) => void;
  clear: () => void;
}

/** The images that go with the next request. */
export function usePictures(): Pictures {
  const t = collabTexts().assist.pictures;
  const [list, setList] = useState<readonly ImagePart[]>([]);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const [reading, setReading] = useState(0);
  /** Files can come while others are still read: each one finds what the ones before left. */
  const queue = useRef(Promise.resolve());
  const current = useRef(list);

  const put = (next: readonly ImagePart[]): void => {
    current.current = next;
    setList(next);
  };
  const read = async (files: readonly File[]): Promise<void> => {
    const { pictures, unread, tooMany } = await readPictures(files, PICTURES_MAX - current.current.length);
    put([...current.current, ...pictures].slice(0, PICTURES_MAX));
    setProblems([...unread.map(t.unreadable), ...(tooMany ? [t.tooMany(PICTURES_MAX)] : [])]);
    setReading((n) => n - 1);
  };
  return {
    list,
    isReading: reading > 0,
    problems,
    add: (files) => {
      if (files.length === 0) return queue.current;
      setReading((n) => n + 1);
      queue.current = queue.current.then(() => read(files));
      return queue.current;
    },
    remove: (index) => {
      put(current.current.filter((_, i) => i !== index));
      setProblems([]);
    },
    clear: () => {
      put([]);
      setProblems([]);
    },
  };
}

const holdsFiles = (e: DragEvent): boolean => e.dataTransfer.types.includes('Files');

type DropHandlers = Pick<HTMLAttributes<HTMLElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'>;

/** Lets files fall on an element: whether some are over it, and what the element listens to. */
export function useFileDrop(onFiles: (files: readonly File[]) => void): { isOver: boolean; handlers: DropHandlers } {
  const [isOver, setOver] = useState(false);
  return {
    isOver,
    handlers: {
      onDragOver: (e) => {
        if (!holdsFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      },
      onDragLeave: (e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(false);
      },
      onDrop: (e) => {
        if (!holdsFiles(e)) return;
        e.preventDefault();
        setOver(false);
        onFiles([...e.dataTransfer.files]);
      },
    },
  };
}

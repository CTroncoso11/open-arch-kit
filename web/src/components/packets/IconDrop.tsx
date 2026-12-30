import { useRef, useState, type DragEvent } from 'react';
import { packetsPanelTexts } from '../../../../src/i18n/packets-panel.ts';
import { ICONS_BYTES_MAX, ICONS_MAX, ICON_BYTES_MAX } from 'oak-format/engine/model/limits.js';
import type { StyleLevel } from '../styles/look';
import { addIconFiles, type IconsAdded } from './svg-files';
import { SvgButton } from './SvgButton';

const texts = packetsPanelTexts();
const NOTHING: IconsAdded = { names: [], problems: [] };
const LIMITS = texts.limits(ICONS_MAX, ICON_BYTES_MAX / 1024, ICONS_BYTES_MAX / 1024);

export const holdsFiles = (e: DragEvent): boolean => e.dataTransfer.types.includes('Files');

/** Where .svg files are dropped or chosen; what happened with each one is said below. `level` goes only in a file with pages. */
export function IconDrop({ level, locked }: { level?: StyleLevel; locked: boolean }) {
  const [over, setOver] = useState(false);
  const [added, setAdded] = useState(NOTHING);
  /** The browser also tells the entries and exits of what is inside. */
  const depth = useRef(0);
  const leave = (): void => {
    depth.current = 0;
    setOver(false);
  };
  const add = async (files: readonly File[]): Promise<void> => setAdded(await addIconFiles(files, level));
  return (
    <div className="flex flex-col gap-1.5">
      <div
        data-icon-drop
        onDragEnter={(e) => {
          if (locked || !holdsFiles(e)) return;
          e.preventDefault();
          depth.current += 1;
          setOver(true);
        }}
        onDragOver={(e) => {
          if (locked || !holdsFiles(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDragLeave={() => {
          depth.current -= 1;
          if (depth.current <= 0) leave();
        }}
        onDrop={(e) => {
          if (!holdsFiles(e)) return;
          e.preventDefault();
          e.stopPropagation();
          leave();
          if (!locked) void add([...e.dataTransfer.files]);
        }}
        className={`flex flex-col items-center gap-1.5 rounded border border-dashed px-3 py-3 text-center text-[11px] leading-4 transition-colors ${over ? 'border-brand bg-[#fbeadc] text-[#1e1a16]' : 'border-steel bg-soft text-muted'}`}
      >
        <SvgButton multiple onFiles={(files) => void add(files)}>
          {texts.choose}
        </SvgButton>
        <span>{over ? texts.dropNow : texts.drop}</span>
        <span>{LIMITS}</span>
      </div>
      {added.problems.length > 0 && (
        <ul role="alert" className="m-0 flex list-none flex-col gap-1 rounded border border-risk bg-risk-soft p-2 text-xs leading-[1.5] break-words text-ink">
          {added.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      <p role="status" className="m-0 text-[11px] leading-4 break-words text-muted empty:hidden">
        {added.names.length > 0 && texts.added(added.names.join(', '))}
      </p>
    </div>
  );
}

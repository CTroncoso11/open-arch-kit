import { useState } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { packetsPanelTexts } from '../../../../src/i18n/packets-panel.ts';
import { usesOf } from '../../../../src/model/look/edit.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { watchPlace } from '../../store/doc';
import { useUi } from '../../store/ui';
import { lookNameFrom, placesOf, type PanelLevel } from '../styles/look';
import { TextInput } from '../ui/TextInput';
import { OwnIconThumb, useOwnIcon } from './OwnIconThumb';
import { definePacket, iconsOf } from './packet-data';
import { readSvgFile } from './svg-files';
import { SvgButton } from './SvgButton';
import { useRemoval } from '../styles/useRemoval';

const texts = packetsPanelTexts();
const shared = inspectorTexts().styles;

function NotDrawn({ svg }: { svg: string }) {
  const reading = useOwnIcon(svg);
  return reading.ok ? null : <p className="m-0 text-[11px] leading-4 break-words text-risk">{texts.notDrawn(reading.reason)}</p>;
}

interface IconListProps {
  file: JsonObject;
  level: PanelLevel;
  title: string;
  paged: boolean;
  onRemoved: () => void;
}

/** The own icons of one level: what each one looks like, its name, another drawing for it, and where it is in use. */
export function IconList({ file, level, title, paged, onRemoved }: IconListProps) {
  const [refused, setRefused] = useState<{ name: string; reason: string }>();
  const [said, setSaid] = useState('');
  const removal = useRemoval({ kind: 'icons', file, level, paged, onRemoved });
  const place = paged ? { level: level.level } : {};
  const rename = (name: string, typed: string): void => {
    const to = lookNameFrom(typed);
    if (to === undefined) return useUi.getState().notify(shared.badName, 'bad');
    definePacket({ action: 'rename_icon', name, to, ...place });
  };
  const replace = async (name: string, [picked]: readonly File[]): Promise<void> => {
    if (!picked) return;
    const isStillHere = watchPlace();
    const reading = await readSvgFile(picked);
    if (!isStillHere()) return;
    setRefused(reading.ok ? undefined : { name, reason: texts.refused(picked.name, reading.reason) });
    setSaid(reading.ok && definePacket({ action: 'set_icon', name, svg: reading.svg, ...place }).changed ? texts.replaced(name) : '');
  };
  return (
    <>
      <ul aria-label={title} className="m-0 flex list-none flex-col gap-1.5 p-0">
        {Object.entries(iconsOf(level)).map(([name, svg]) => (
          <li key={name} className="flex flex-col gap-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <OwnIconThumb svg={svg} className="size-8 border border-line" />
              <TextInput mode="blur" aria-label={texts.renameIcon(name)} title={shared.renameHint} maxLength={40} value={name} onCommit={(typed) => rename(name, typed)} className="w-auto! flex-[1_1_88px]" />
              <span data-uses className="flex-none text-[11px] text-muted">
                {shared.places(placesOf(file, usesOf(file, level.place.at, 'icons', name)).length)}
              </span>
              <span className="ml-auto flex flex-none gap-1">
                <SvgButton variant="ghost" label={texts.replace(name)} onFiles={(files) => void replace(name, files)} className="min-w-7 px-1.5! text-sm">
                  ⟳
                </SvgButton>
                {removal.button(name)}
              </span>
            </div>
            <NotDrawn svg={svg} />
            {refused?.name === name && (
              <p role="alert" className="m-0 text-xs leading-[1.5] break-words text-risk">
                {refused.reason}
              </p>
            )}
            {removal.question(name)}
          </li>
        ))}
      </ul>
      <p role="status" className="sr-only">
        {said}
      </p>
    </>
  );
}

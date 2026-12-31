import { useRef, useState } from 'react';
import { packetsPanelTexts } from '../../../../src/i18n/packets-panel.ts';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import { useDoc, useFileDoc } from '../../store/doc';
import { Section } from '../inspector/InspectorParts';
import { LIST_TITLES } from '../shell/DefinitionLevels';
import { LevelPicker } from '../styles/LevelPicker';
import { panelLevels, type StyleLevel } from '../styles/look';
import { IconDrop } from './IconDrop';
import { IconList } from './IconList';
import { iconsOf } from './packet-data';

const texts = packetsPanelTexts();

/** The own icons of the file: where they come in, and the list of each level. */
export function IconsSection({ locked }: { locked: boolean }) {
  const file = useFileDoc();
  const page = useDoc((s) => s.page);
  const section = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<StyleLevel>('page');
  if (!file) return null;
  const levels = panelLevels(file, page);
  const paged = isPagesDoc(file);
  const hasPage = levels.some(({ level }) => level === 'page');
  return (
    <div ref={section} tabIndex={-1} className="outline-none">
      <Section id="ownIcons" title={texts.icons}>
        <fieldset disabled={locked} className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
          <p className="m-0 text-xs leading-[1.55] text-muted">{texts.iconsHint}</p>
          {hasPage && <LevelPicker value={picked} onChange={setPicked} />}
          <IconDrop key={page ?? ''} level={hasPage ? picked : undefined} locked={locked} />
          {levels
            .filter((found) => Object.keys(iconsOf(found)).length > 0)
            .map((found) => (
              <div key={found.level} className="flex flex-col gap-1.5">
                {paged && <span className="text-[11px] text-muted">{LIST_TITLES[found.level]}</span>}
                <IconList
                  file={file}
                  level={found}
                  title={paged ? `${texts.icons}: ${LIST_TITLES[found.level].toLowerCase()}` : texts.iconList}
                  paged={paged}
                  onRemoved={() => section.current?.focus()}
                />
              </div>
            ))}
        </fieldset>
      </Section>
    </div>
  );
}

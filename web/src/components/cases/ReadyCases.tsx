import { useRef } from 'react';
import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import { BackButton, ROW, ROW_MAIN } from '../canvas/player/panel-parts';
import { useGoBack } from '../canvas/player/pick-hooks';
import { addReadyCase } from '../ready/apply';
import { READY_ITEMS } from '../ready/pieces';
import { openReady, useReadyCases } from '../ready/store';
import { PanelInfo, PanelTitle } from '../shell/panels/PanelHeader';
import { Chip } from '../ui/Chip';
import { openCase } from './case-edit';

const close = (): void => useReadyCases.setState({ open: false });

/** The technical cases that are ready: one press adds it to the diagram, with its boxes guessed, and opens it. */
export function ReadyCases() {
  const t = casesPanelTexts().cases;
  const root = useRef<HTMLDivElement>(null);
  const onKeyDown = useGoBack(root, () => ({ close }));
  return (
    <div className="contents" onKeyDown={onKeyDown}>
      <BackButton label={t.back} onClick={close} />
      <PanelTitle>{t.ready}</PanelTitle>
      <PanelInfo>
        <span className="truncate">{t.readyHint}</span>
      </PanelInfo>
      <div ref={root} className="flex flex-col gap-2 px-3.5">
        <ul aria-label={t.ready} className="m-0 flex list-none flex-col gap-[7px] p-0">
          {READY_ITEMS.case.map((item) => (
            <li key={item.id} className={ROW}>
              <button
                type="button"
                onClick={() => {
                  const id = addReadyCase(item);
                  if (id === undefined) return;
                  openCase(id);
                  close();
                }}
                className={`${ROW_MAIN} px-3.5 py-2`}
              >
                <span className="block text-[14px] leading-tight font-bold">{item.name}</span>
                <span className="mt-0.5 block text-[13px] leading-tight text-muted">{item.about}</span>
              </button>
            </li>
          ))}
        </ul>
        <Chip glyph="target" onClick={() => openReady('case')} className="self-start">
          {t.readyBoxes}
        </Chip>
      </div>
    </div>
  );
}

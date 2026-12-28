import { useRef, useState } from 'react';
import { dataPanelTexts } from '../../../../src/i18n/data-panel.ts';
import { useFileDoc, useParsedDoc } from '../../store/doc';
import { BackButton, ROW_MAIN } from '../canvas/player/panel-parts';
import { useGoBack } from '../canvas/player/pick-hooks';
import { PanelTitle } from '../shell/panels/PanelHeader';
import { LevelPicker } from '../styles/LevelPicker';
import type { StyleLevel } from '../styles/look';
import { DATA_KINDS, type DataKind, type DatumKey } from './kinds';
import { KindIcon } from './KindIcon';
import { hasPlaceInBox, makeDatum, whyNot } from './make';

interface AddDatumProps {
  /** The page on the canvas can have its own ones. */
  paged: boolean;
  /** The box that the list is about: the new one goes there. */
  box: string | undefined;
  /** The case that has the last value that was open. */
  caseId: string | undefined;
  /** It was asked for in the box itself. */
  here: boolean;
  onBack: () => void;
  onMade: (key: DatumKey) => void;
}

/** Asks for the type of a new datum, and makes it at once. */
export function AddDatum({ paged, box, caseId, here, onBack, onMade }: AddDatumProps) {
  const texts = dataPanelTexts();
  const file = useFileDoc();
  const doc = useParsedDoc();
  const root = useRef<HTMLDivElement>(null);
  const onKeyDown = useGoBack(root, () => ({ close: onBack }));
  const notHere: Partial<Record<DataKind, string>> = texts.notHere;
  const [level, setLevel] = useState<StyleLevel>(paged ? 'page' : 'file');
  const make = (kind: DataKind): void => {
    const made = makeDatum(kind, { ...(paged ? { level } : {}), ...(box === undefined ? {} : { box }), ...(caseId === undefined ? {} : { caseId }) });
    if (made) onMade(made);
  };
  return (
    <div ref={root} onKeyDown={onKeyDown} className="flex min-w-0 flex-col gap-[7px]">
      <BackButton label={texts.back} onClick={onBack} />
      <PanelTitle>
        <h3 className="m-0 truncate">{texts.whichKind}</h3>
      </PanelTitle>
      {paged && (
        <div className="pb-1.5">
          <LevelPicker value={level} onChange={setLevel} />
        </div>
      )}
      {DATA_KINDS.map((kind) => {
        const why = here && box !== undefined && !hasPlaceInBox(kind) ? notHere[kind] : whyNot(kind, file, doc);
        const { one, what } = texts.kinds[kind];
        return (
          <button
            key={kind}
            type="button"
            disabled={why !== undefined}
            onClick={() => make(kind)}
            className={`${ROW_MAIN} flex min-h-[58px]! flex-none items-center gap-3 bg-ink/6 px-3 py-2 hover:enabled:bg-ink/10 disabled:cursor-default`}
          >
            <span className={why === undefined ? '' : 'opacity-45'}>
              <KindIcon kind={kind} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-bold">{one}</span> <span className="block text-[13px] leading-[1.35] text-muted">{why ?? what}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

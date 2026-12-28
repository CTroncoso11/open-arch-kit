import { useEffect, useRef, type RefObject } from 'react';
import { dataPanelTexts } from '../../../../src/i18n/data-panel.ts';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { NOTE, WIDE } from '../canvas/player/panel-parts';
import { usePieces } from '../canvas/player/usePieces';
import { IconsSection } from '../packets/IconsSection';
import { DefinitionsPanel, type OpenFile } from '../shell/DefinitionsPanel';
import { PanelStrip } from '../shell/panels/PanelHeader';
import { panelLevels } from '../styles/look';
import { useReturnFocus } from '../styles/useReturnFocus';
import { Chip } from '../ui/Chip';
import { AddDatum } from './AddDatum';
import { useBoxTags } from './box-tags';
import { useBoxInView, useDataPresses } from './data-presses';
import { useDataRows } from './data-rows';
import { hasPlaceInBox } from './make';
import { DataRows, scrollerOf, useOpenRow } from './DataRows';
import { rowId, type DataKind, type DataRow } from './kinds';
import { KindChips } from './KindChips';
import { useDataPanel } from './store';

/** What had the keyboard went away with the editor: its row takes it, or the list when the row went too. */
function useListFocus(open: string | undefined): RefObject<HTMLDivElement | null> {
  const list = useRef<HTMLDivElement>(null);
  const left = useRef<string>(undefined);
  useEffect(() => {
    const before = left.current;
    left.current = open;
    if (before === undefined || before === open || document.activeElement !== document.body) return;
    const rows = list.current?.querySelectorAll<HTMLElement>('[data-edit]') ?? [];
    ([...rows].find((row) => row.dataset.edit === (open ?? before)) ?? list.current)?.focus({ preventScroll: true });
  }, [open]);
  return list;
}

function Empty({ box, kind }: { box: string | undefined; kind: DataKind | undefined }) {
  const texts = dataPanelTexts();
  const { names } = usePieces();
  const many = kind && texts.kinds[kind].many;
  if (box === undefined) return <p className={NOTE}>{many === undefined ? texts.empty : texts.emptyKind}</p>;
  return <p className={NOTE}>{many === undefined ? texts.emptyBox(names.piece(box)) : texts.emptyBoxKind(names.piece(box), many)}</p>;
}

function PanelBody({ file, page, locked, rows, opened }: OpenFile & { rows: readonly DataRow[]; opened: DataRow | undefined }) {
  const texts = dataPanelTexts();
  const kind = useDataPanel((s) => s.kind);
  const isAdding = useDataPanel((s) => s.isAdding);
  const isHere = useDataPanel((s) => s.isHere);
  const { edit, setAdding, setKind, setMade } = useDataPanel.getState();
  const box = useBoxInView();
  const openId = opened && rowId(opened.key);
  const list = useListFocus(openId);
  const top = useRef<HTMLDivElement>(null);
  const lastCase = useRef<string>(undefined);
  useBoxTags(rows);
  useDataPresses(locked ? undefined : opened?.key);
  useEffect(() => {
    if (opened?.key.kind === 'value') lastCase.current = opened.key.caseId;
  }, [opened]);
  // Another list starts from its first row; what is open says where it goes by itself.
  const isOpen = opened !== undefined;
  useEffect(() => {
    const view = scrollerOf(top.current);
    if (view && !isOpen) view.scrollTop = 0;
  }, [kind, box, isAdding]);

  if (isAdding && !locked)
    return (
      <div ref={top} className="px-3.5">
        <AddDatum
          paged={panelLevels(file, page).some(({ level }) => level === 'page')}
          box={box}
          here={isHere}
          caseId={lastCase.current}
          onBack={() => setAdding(false)}
          onMade={(key) => {
            if (kind !== undefined && kind !== key.kind) setKind(undefined);
            // What has no place in the box would leave the list when it is closed.
            if (box !== undefined && !hasPlaceInBox(key.kind)) useSelection.getState().clear();
            setMade(key);
            edit(key);
          }}
        />
      </div>
    );

  const inBox = box === undefined ? rows : rows.filter(({ boxes }) => boxes.includes(box));
  // What is open stays in the list, whatever the list is about.
  const shown = rows.filter((row) => row === opened || ((kind === undefined || row.key.kind === kind) && (box === undefined || row.boxes.includes(box))));
  const choose = (next: DataKind | undefined): void => {
    const { sheet, setSheet } = useUi.getState();
    if (sheet === 'peek') setSheet('half');
    setKind(next);
  };
  return (
    <div ref={top}>
      <PanelStrip>
        <KindChips rows={inBox} kind={kind} onKind={choose} box={box} onClearBox={() => useSelection.getState().clear()} />
      </PanelStrip>
      <div ref={list} tabIndex={-1} className={`px-3.5 outline-none ${locked ? '' : '-mt-2 [@media(max-height:700px)]:-mt-3'}`}>
        {shown.length > 0 ? <DataRows rows={shown} editing={opened?.key} onEdit={edit} locked={locked} label={texts.list} /> : <Empty box={box} kind={kind} />}
      </div>
      {kind === 'packet' && <IconsSection locked={locked} />}
    </div>
  );
}

/** Always at the bottom of the panel while nothing is open. */
function AddButton({ hidden }: { hidden: boolean }) {
  const isAdding = useDataPanel((s) => s.isAdding);
  const button = useReturnFocus(isAdding);
  if (hidden || isAdding) return null;
  return (
    <div className="flex-none px-3.5 pt-2 pb-3 [@media(max-height:700px)]:py-0.5">
      <Chip ref={button} on glyph="add" onClick={() => useDataPanel.getState().setAdding(true)} className={`${WIDE} [@media(max-height:700px)]:min-h-11!`}>
        {dataPanelTexts().addDatum}
      </Chip>
    </div>
  );
}

/** All the data of the file in one list: values of the cases, packets, bodies, tables and endpoints. */
export function DataPanel() {
  const texts = dataPanelTexts();
  const isAdding = useDataPanel((s) => s.isAdding);
  const rows = useDataRows();
  const editing = useDataPanel((s) => s.editing);
  const opened = useOpenRow(rows, editing, useDataPanel.getState().edit);
  return (
    <DefinitionsPanel
      title={texts.title}
      count={() => (isAdding ? texts.eachPlace : texts.count(rows.length))}
      imported={texts.imported}
      foot={({ locked }) => <AddButton hidden={locked || opened !== undefined} />}
    >
      {(open) => <PanelBody {...open} rows={rows} opened={opened} />}
    </DefinitionsPanel>
  );
}

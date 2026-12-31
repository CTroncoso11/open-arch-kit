import { useEffect, useMemo, useRef, useState } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { diagramLocked, useDoc } from '../../store/doc';
import { usePieces } from '../canvas/player/usePieces';
import { NOTE } from '../canvas/player/panel-parts';
import { Section } from '../inspector/InspectorParts';
import { Chip } from '../ui/Chip';
import { useDataRows } from './data-rows';
import { DataRows, useOpenRow } from './DataRows';
import type { DatumKey } from './kinds';
import { openData, useDataPanel } from './store';

/** What is in a box, of any kind, with the same rows and editors as the panel of the data. */
export function BoxData({ id }: { id: string }) {
  const t = inspectorTexts().boxData;
  const locked = useDoc(diagramLocked);
  const { names } = usePieces();
  const all = useDataRows();
  const rows = useMemo(() => all.filter(({ boxes }) => boxes.includes(id)), [all, id]);
  const [editing, setEditing] = useState<DatumKey>();
  const opened = useOpenRow(all, editing, setEditing);
  const isOpen = opened !== undefined && rows.includes(opened);
  const add = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  // The keyboard was in what went away.
  useEffect(() => {
    if (wasOpen.current && !isOpen && document.activeElement === document.body) add.current?.focus({ preventScroll: true });
    wasOpen.current = isOpen;
  }, [isOpen]);
  // The box stays selected, and the new one goes in it.
  const addHere = (): void => {
    openData();
    useDataPanel.getState().setAdding(true, true);
  };
  return (
    <Section id="boxData" title={t.title}>
      <div className="flex min-w-0 flex-col gap-2">
        {rows.length === 0 ? <p className={NOTE}>{t.none(names.piece(id))}</p> : <DataRows rows={rows} editing={opened?.key} onEdit={setEditing} locked={locked} label={t.title} />}
        {!locked && (
          <Chip ref={add} glyph="add" onClick={addHere} className="self-start">
            {t.add}
          </Chip>
        )}
      </div>
    </Section>
  );
}

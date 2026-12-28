import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { diagramLocked, useDoc } from '../../store/doc';
import { openPartDoc } from '../inspector/parts/test-utils';
import { DatumEditor } from './DatumEditor';
import { rowId, type DatumKey } from './kinds';

function Opened({ start }: { start: DatumKey }) {
  const [datum, setDatum] = useState<DatumKey | undefined>(start);
  const locked = useDoc(diagramLocked);
  return datum ? (
    <section aria-label={rowId(datum)}>
      <DatumEditor datum={datum} locked={locked} onKey={setDatum} onRemoved={() => setDatum(undefined)} />
    </section>
  ) : (
    <p>nada abierto</p>
  );
}

/** One datum of a file open in its editor, as a row of the list has it. */
export function openDatum(doc: JsonObject, datum: DatumKey): void {
  openPartDoc(structuredClone(doc), doc.type === 'pages' ? 'pages' : 'architecture');
  render(<Opened start={datum} />);
}

/** Which datum is open now; undefined when it was deleted. */
export const openedNow = (): string | undefined => screen.queryByRole('region', { name: /^(value|packet|body|table|endpoint) / })?.getAttribute('aria-label') ?? undefined;
export const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
export const press = (name: string | RegExp): Promise<void> => userEvent.click(button(name));
export async function write(label: string, text: string): Promise<void> {
  const field = screen.getByLabelText(label);
  await userEvent.clear(field);
  await userEvent.type(field, `${text}{Enter}`);
}
export const undoSteps = (): number => useDoc.getState().past.length;

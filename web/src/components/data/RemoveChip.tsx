import type { Ref } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { Chip } from '../ui/Chip';

/** The button at the end of an editor that deletes what is open. */
export function RemoveChip({ name, onClick, ref }: { name: string; onClick: () => void; ref?: Ref<HTMLButtonElement> }) {
  const label = inspectorTexts().service.removeOne(name);
  return (
    <Chip ref={ref} glyph="remove" aria-label={label} title={label} onClick={onClick} className="ml-auto text-risk!">
      {inspectorTexts().styles.takeOff}
    </Chip>
  );
}

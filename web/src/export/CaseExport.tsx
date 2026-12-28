import { useEffect, useState } from 'react';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import type { ExportFormat } from '../api/schemas';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { downloadExport } from './actions';
import { DEFAULT_CHOICE, FORMAT_INFO } from './formats';
import { supportedFormats } from './local/support';

const MOVING: readonly ExportFormat[] = ['gif', 'mp4', 'webm', 'webp-animated', 'svg-animated'];

interface CaseExportProps {
  cases: readonly { id: string; title?: string }[];
  /** The case on screen: the one that is asked for first. */
  chosen: string | undefined;
}

/** Saves the animation of one case, or that of the diagram, as a file that moves. */
export function CaseExport({ cases, chosen }: CaseExportProps) {
  const [picked, setPicked] = useState<string>();
  const [format, setFormat] = useState<ExportFormat>('gif');
  const [formats, setFormats] = useState<ReadonlySet<ExportFormat>>();
  const [isBusy, setIsBusy] = useState(false);
  const t = playTexts().stage;
  const what = picked ?? chosen ?? '';

  useEffect(() => {
    let isLive = true;
    void supportedFormats().then((list) => isLive && setFormats(list));
    return () => {
      isLive = false;
    };
  }, []);
  useEffect(() => setPicked(undefined), [chosen]);

  const save = async (): Promise<void> => {
    setIsBusy(true);
    await downloadExport({ ...DEFAULT_CHOICE, format, scale: 1 }, undefined, what === '' ? {} : { scenario: what });
    setIsBusy(false);
  };
  return (
    <div role="group" aria-label={t.exportWhat} className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
      <div className="min-w-36 flex-1 sm:max-w-64">
        <Select label={t.exportWhat} value={what} blank={t.wholeDiagram} options={cases.map(({ id, title }) => ({ value: id, label: title ?? id }))} onChange={setPicked} />
      </div>
      <div className="min-w-28">
        <Select
          label={t.exportAs}
          value={format}
          options={MOVING.map((value) => ({ value, label: FORMAT_INFO[value].label, disabled: formats !== undefined && !formats.has(value) }))}
          onChange={(value) => setFormat(MOVING.find((known) => known === value) ?? 'gif')}
        />
      </div>
      <Button disabled={isBusy} onClick={() => void save()}>
        {t.exportCase}
      </Button>
    </div>
  );
}

import { resolvePageFile, type PageInfo } from 'oak-format/engine/model/pages.js';
import { useDoc } from '../../../store/doc';
import { Button } from '../../ui/Button';
import { switchFile } from '../navigation';
import { shellTexts } from '../../../../../src/i18n/shell.ts';

export function pageFilePath(page: PageInfo): string | undefined {
  const file = useDoc.getState().file;
  return file && page.file !== undefined ? resolvePageFile(file, page.file) : undefined;
}

export function OpenPageFile({ page }: { page: PageInfo }) {
  return (
    <Button
      className="rounded-full"
      onClick={() => {
        const path = pageFilePath(page);
        if (path) void switchFile(path);
      }}
    >
      {shellTexts().pages.openFile}
    </Button>
  );
}

/** A page whose diagram lives in another file: shown read-only here, edited in its own file. */
export function PageFileNote({ page }: { page: PageInfo }) {
  return (
    <div className="flex flex-col items-start gap-3 px-3.5 text-xs leading-[1.55] text-muted">
      <p>
        {shellTexts().pages.shows}
        <b className="font-mono text-navy">{page.file}</b>
        {shellTexts().pages.showsAfter}
      </p>
      <OpenPageFile page={page} />
    </div>
  );
}

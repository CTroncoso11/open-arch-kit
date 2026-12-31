import { useState, type ReactNode } from 'react';
import { diagramLocked, useDoc } from '../../store/doc';
import type { SectionId } from '../../store/sections';
import { useUi } from '../../store/ui';
import { CaptionLine } from '../ui/Field';
import { Kbd } from '../ui/Kbd';
import { Glyph } from '../ui/Glyph';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

function InspectorHead({ tag, name }: { tag: string; name: string }) {
  return (
    <div className="flex min-h-[41px] items-center gap-x-2 border-b border-line px-3.5">
      <span className="flex-none rounded-sm bg-blue px-1.5 py-px text-[9px] font-bold tracking-[.1em] text-white uppercase">{tag}</span>
      <b className="truncate font-mono text-xs font-normal text-navy" title={name}>
        {name}
      </b>
    </div>
  );
}

/** The properties column; for a shared document this session may only look at, every field is shown but disabled. */
export function Shell({ tag, name, children }: { tag: string; name: string; children?: ReactNode }) {
  const locked = useDoc(diagramLocked);
  return (
    <aside aria-label={texts.shell.properties} className="flex min-h-0 min-w-0 flex-col border-l border-line bg-white">
      <InspectorHead tag={tag} name={name} />
      <div className="min-h-0 flex-1 overflow-auto pt-3 pb-6">
        {locked && <Note>{texts.shell.readOnly}</Note>}
        <fieldset disabled={locked} aria-readonly={locked || undefined} className="m-0 min-w-0 border-0 p-0">
          {children}
        </fieldset>
      </div>
    </aside>
  );
}

/** A part of a panel that can be closed; it stays so for all the elements, also the next time. An empty one starts closed, and opening it is not kept. */
export function Section({ id, title, note, empty = false, children }: { id: SectionId; title: string; note?: ReactNode; empty?: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  const stored = useUi((s) => s.closedSections.includes(id));
  const closed = empty ? !shown : stored;
  // A `details` can be opened in a file that is only to look at, where every button is disabled.
  return (
    <details open={!closed} className="group/section px-3.5 pt-5">
      <summary
        onClick={(e) => {
          e.preventDefault();
          if (empty) setShown(!shown);
          else useUi.getState().toggleSection(id);
        }}
        className="cursor-pointer list-none rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden"
      >
        <CaptionLine note={note}>
          <h3 className="flex items-center gap-1 pb-2 text-[10px] font-bold tracking-[.12em] text-muted uppercase">
            <Glyph name="chevron" className="size-2.5 -rotate-90 transition-transform group-open/section:rotate-0 motion-reduce:transition-none" />
            {title}
          </h3>
        </CaptionLine>
      </summary>
      {!closed && children}
    </details>
  );
}

export function Note({ children, bad = false }: { children: ReactNode; bad?: boolean }) {
  return <p className={`px-3.5 text-xs leading-[1.55] ${bad ? 'text-risk' : 'text-muted'}`}>{children}</p>;
}

export function Actions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-1.5 px-3.5 pt-4 [&>button]:flex-[1_1_auto]">{children}</div>;
}

export function ShortcutList() {
  return (
    <p className="px-3.5 text-xs text-muted">
      {texts.shell.press} <Kbd>?</Kbd> {texts.shell.or}{' '}
      <button type="button" className="font-semibold text-brand underline" onClick={() => useUi.getState().setShortcutsOpen(true)}>
        {texts.shell.openShortcuts}
      </button>
      .
    </p>
  );
}

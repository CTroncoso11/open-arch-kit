import type { ReactNode } from 'react';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import type { InheritedValue } from './look';
import { useDoc, useFileDoc } from '../../store/doc';
import { openTemplate, templateLevel } from './four-store';

const texts = inspectorTexts().styles;
const four = fourPanelTexts().inspector;

const REMOVE = 'cursor-pointer rounded-sm text-[11px] leading-4 font-semibold text-brand-dark underline focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default disabled:text-muted pointer-coarse:min-h-11';

interface LookNoteProps {
  field: string;
  /** The element, or the style, says something itself. */
  own: boolean;
  inherited: InheritedValue | undefined;
  /** The field belongs to a style, where any value can be taken out. */
  inStyle?: boolean;
  /** How the way out is said when the field is neither of an element nor of a style. */
  takeOff?: string;
  onClear: () => void;
}

const WayOut = ({ label, text, onClick }: { label: string; text: ReactNode; onClick: () => void }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} className={REMOVE}>
    {text}
  </button>
);

/** Next to the name of a field: which style, template or package gives its value, or how to go back to it. */
export function LookNote({ field, own, inherited, inStyle = false, takeOff = texts.takeOffField(field), onClear }: LookNoteProps) {
  if (!inherited) return own && inStyle ? <WayOut label={takeOff} text={texts.takeOff} onClick={onClear} /> : null;
  const { from, selector } = inherited;
  if (from === 'template') return own ? <WayOut label={four.backToTemplate(field, selector)} text={four.backShort} onClick={onClear} /> : <FromTemplate field={field} name={selector} />;
  const giver = inherited.package === undefined ? selector : `${selector} (${inherited.package})`;
  if (own) return <WayOut label={texts.takeOffOwn(field, giver)} text={texts.takeOff} onClick={onClear} />;
  return (
    <span title={inherited.package === undefined ? texts.fromHint(field, selector) : four.fromPackage(field, inherited.package, selector)} className="min-w-0 truncate text-[11px] leading-4 text-muted">
      {inherited.package === undefined ? texts.from : four.fromPackageShort(inherited.package)} <code className="font-mono text-brand-dark">{selector}</code>
    </span>
  );
}

/** The template that gives the value, which leads to it; one that only a package gives is not changed here. */
function FromTemplate({ field, name }: { field: string; name: string }) {
  const file = useFileDoc();
  const page = useDoc((s) => s.page);
  return (
    <span title={four.fromTemplate(field, name)} className="min-w-0 truncate text-[11px] leading-4 text-muted">
      {four.template}{' '}
      {templateLevel(file, page, name) ? (
        <WayOut label={four.changeTemplate(name)} text={<code className="font-mono">{name}</code>} onClick={() => openTemplate(name)} />
      ) : (
        <code className="font-mono text-brand-dark">{name}</code>
      )}
    </span>
  );
}

import { useState, type FormEvent } from 'react';
import type { StarterType } from '../../api/schemas';
import type { Template } from '../../api/templates';
import { useUi } from '../../store/ui';
import { useAction } from '../cloud/useAction';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Field } from '../ui/Field';
import { INPUT } from '../ui/TextInput';
import { FormatToggle } from './FormatToggle';
import { KindButtons } from './KindPicker';
import { UNNAMED, type CreateDiagram } from './new-diagram';
import { TemplateGallery } from './start/TemplateGallery';
import { shellTexts } from '../../../../src/i18n/shell.ts';

type Source = 'blank' | 'template';

const TEXTS = shellTexts().newDiagram;

const SOURCES: readonly (readonly [Source, string])[] = [
  ['blank', TEXTS.blank],
  ['template', TEXTS.fromTemplate],
];

interface NewDiagramDialogProps<T extends StarterType> {
  open: boolean;
  onClose: () => void;
  create: CreateDiagram<T>;
  /** The types on offer; every one when it is left out. */
  only?: (kind: StarterType) => kind is T;
  /** The type Enter creates from the name field. */
  first: T;
}

/** «Nuevo diagrama»: picking a type or a template creates the diagram and opens it; the name is optional. */
export function NewDiagramDialog<T extends StarterType>({ open, onClose, create, only, first }: NewDiagramDialogProps<T>) {
  const [name, setName] = useState('');
  const [source, setSource] = useState<Source>('blank');
  const format = useUi((s) => s.newFormat);
  const { busy, error, setError, run } = useAction();

  const close = (): void => {
    setName('');
    setError('');
    onClose();
  };

  const make = (work: () => Promise<void>): void => {
    if (busy) return;
    void run(async () => {
      await work();
      close();
    });
  };
  const blank = (type: T): void => make(() => create({ name: name.trim() || UNNAMED, type, format }));
  const fromTemplate = (template: Template): void => make(() => create({ name: name.trim() || template.title, template }));

  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (source === 'blank') blank(first);
  };

  return (
    <Dialog open={open} onClose={close} labelledBy="newttl" className={source === 'template' ? 'w-[min(760px,calc(100vw-24px))]' : 'w-[min(460px,calc(100vw-24px))]'}>
      <form onSubmit={submit} aria-busy={busy} className="grid max-h-[calc(100dvh-48px)] grid-cols-2 gap-3 overflow-auto px-5 pt-[18px] pb-4">
        <h2 id="newttl" className="col-span-2 text-[15px] font-bold text-navy">
          {shellTexts().common.newDiagram}
        </h2>
        <Field label={TEXTS.name} htmlFor="newname">
          <input id="newname" autoComplete="off" maxLength={120} placeholder={UNNAMED} value={name} onChange={(e) => setName(e.target.value)} className={INPUT} />
        </Field>
        <div role="tablist" aria-label={TEXTS.origin} className="col-span-2 flex overflow-hidden rounded border border-line">
          {SOURCES.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={source === value}
              onClick={() => setSource(value)}
              className={`flex-1 cursor-pointer px-2.5 py-1.5 text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${
                source === value ? 'bg-action font-bold text-on-action' : 'bg-white text-blue hover:bg-soft'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {source === 'template' ? (
          <div className="col-span-2 max-h-[46dvh] min-h-[160px] overflow-auto rounded border border-line bg-soft p-2.5">
            <TemplateGallery busy={busy} onUse={fromTemplate} />
          </div>
        ) : (
          <>
            <KindButtons id="newtype" label={TEXTS.pickType} busy={busy} onPick={blank} only={only} />
            <FormatToggle value={format} onChange={useUi.getState().setNewFormat} />
          </>
        )}
        <div className="col-span-2 flex min-h-7 items-center justify-end gap-2">
          <p role="alert" className="mr-auto min-w-0 text-xs text-risk">
            {error}
          </p>
          <Button onClick={close}>{shellTexts().common.cancel}</Button>
        </div>
      </form>
    </Dialog>
  );
}

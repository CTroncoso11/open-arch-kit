import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import type { TemplatePartKind, Parts } from 'oak-format/engine/model/four/parts.js';
import { PART_KINDS } from 'oak-format/engine/model/four/parts.js';
import type { Template } from 'oak-format/engine/model/four/types.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import { elementDoc, groupable, groupedParts, newPart, partsIn, removedParts, renamedPart, ungroupedParts } from '../../../../src/elements/element.ts';
import { elementsTexts } from '../../../../src/i18n/elements.ts';
import { defineTemplate } from '../../store/four-commands';
import { undoable, useDoc, useFileDoc, useParsedDoc, type HistoryMode } from '../../store/doc';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { FieldControl } from '../inspector/FieldControl';
import { FIELDS, fieldSetFor } from '../inspector/fields';
import { panelLevels, useLevelDefinitions, useWrittenDefinitions, type PanelLevel } from '../styles/look';
import { PaintColors } from '../styles/PaintPicker';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { CAPTION } from '../ui/Field';
import { Glyph, type GlyphName } from '../ui/Glyph';
import { IconButton } from '../ui/IconButton';
import { NumberSlider } from '../ui/NumberSlider';
import { ElementBoard } from './ElementBoard';
import { elementKind, readable } from './element-actions';
import { boxIn, useElementSvg } from './element-svg';
import { PartFields } from './PartFields';
import { closeElement, useElementEditor } from './store';

const all = elementsTexts();
const texts = all.editor;
const GLYPHS: Readonly<Record<TemplatePartKind, GlyphName>> = { text: 'text', icon: 'star', figure: 'rect', line: 'minus', status: 'pulse', port: 'target' };
/** What the whole element has here; the panel has the rest. */
const WHOLE_FIELDS: ReadonlySet<string> = new Set(['fill', 'stroke', 'radius', 'shadow', 'textColor']);
const CARD = 'min-h-0 overflow-y-auto rounded-2xl border border-line bg-white p-3';
const SIZE = { min: 24, max: 1600 } as const;

const without = (record: JsonObject): JsonObject => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== null && value !== undefined));

interface EditorProps {
  name: string;
  level: PanelLevel;
  template: Template;
  paged: boolean;
  titleId: string;
}

function EditorBody({ name, level, template, paged, titleId }: EditorProps) {
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [stretch, setStretch] = useState(100);
  const doc = useParsedDoc();
  const vocab = useWorkspace((s) => s.vocab);
  const canUndo = useDoc(undoable);
  const canRedo = useDoc((s) => s.future.length > 0);
  const definitions = useLevelDefinitions(level, paged);
  const written = useWrittenDefinitions();
  const kind = elementKind(doc);
  const parts = partsIn(template);
  const chosen = picked.filter((one) => Object.hasOwn(parts, one));
  const [only] = chosen.length === 1 ? chosen : [];
  const at = paged ? { level: level.level } : {};

  const plain = useMemo(() => elementDoc(template, written, { kind, title: readable(name), sub: all.sampleSub }), [template, written, kind, name]);
  const usual = useElementSvg(plain);
  const natural = usual.svg === undefined ? undefined : boxIn(usual.svg);
  const grown = useMemo(
    () => (stretch === 100 || !natural ? plain : elementDoc(template, written, { kind, title: readable(name), sub: all.sampleSub, size: { w: Math.round((natural.w * stretch) / 100), h: Math.round((natural.h * stretch) / 100) } })),
    [plain, stretch, natural?.w, natural?.h],
  );
  const { svg, error } = useElementSvg(grown);

  const save = (next: JsonObject, mode?: HistoryMode): boolean => defineTemplate({ action: 'set', name, template: without(next) as Template, ...at }, mode).changed;
  const saveParts = (next: Parts, mode?: HistoryMode): boolean => save({ ...template, parts: next as unknown as Json }, mode);
  const setParts = (changed: Parts, mode?: HistoryMode): void => void saveParts({ ...parts, ...changed }, mode);
  const remove = (names: readonly string[]): void => {
    if (saveParts(removedParts(parts, names))) setPicked([]);
  };
  const grouped = groupedParts(parts, chosen);
  const ungrouped = ungroupedParts(parts, chosen);
  const group = (): void => {
    if (grouped && saveParts(grouped)) setPicked(groupable(parts, chosen));
  };
  const ungroup = (): void => {
    if (ungrouped) saveParts(ungrouped);
  };
  const keys = (e: KeyboardEvent): void => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'g') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey) ungroup();
    else group();
  };
  const pickInList = (one: string | undefined, add: boolean): void => {
    if (one === undefined) return setPicked([]);
    setPicked(!add ? [one] : chosen.includes(one) ? chosen.filter((name) => name !== one) : [...chosen, one]);
  };
  const add = (what: TemplatePartKind): void => {
    const made = newPart(parts, what, all.sampleText);
    if (!made) return useUi.getState().notify(texts.full, 'bad');
    if (saveParts({ ...parts, [made.name]: made.part })) setPicked([made.name]);
  };
  const resize = ({ w, h }: { w: number; h: number }): void => {
    const side = (n: number): number => Math.round(Math.min(SIZE.max, Math.max(SIZE.min, (n * 100) / stretch)));
    save({ ...template, w: side(w), h: side(h) });
  };

  return (
    <PaintColors value={definitions.colors}>
      <div role="presentation" onKeyDown={keys} className="flex h-full min-h-0 flex-col gap-3 p-4 max-md:p-2.5">
        <header className="flex items-center gap-2">
          <h2 id={titleId} className="m-0 min-w-0 flex-1 truncate text-base font-bold text-navy">
            {texts.title(name)}
          </h2>
          <IconButton variant="ghost" label={texts.undo} disabled={!canUndo} onClick={() => useDoc.getState().undo()}>
            <Glyph name="undo" className="size-4" />
          </IconButton>
          <IconButton variant="ghost" label={texts.redo} disabled={!canRedo} onClick={() => useDoc.getState().redo()}>
            <Glyph name="redo" className="size-4" />
          </IconButton>
          <Button variant="primary" onClick={closeElement}>
            {texts.close}
          </Button>
        </header>
        <div className="grid min-h-0 flex-1 grid-cols-[170px_minmax(0,1fr)_280px] gap-3 max-md:grid-cols-1 max-md:grid-rows-[auto_minmax(220px,1fr)_minmax(0,1fr)]">
          <div className={`${CARD} flex flex-col gap-3 max-md:max-h-40`}>
            <div role="group" aria-label={texts.add} className="flex flex-col gap-0.5 max-md:flex-row max-md:flex-wrap">
              <span className={CAPTION}>{texts.add}</span>
              {PART_KINDS.map((one) => (
                <button key={one} type="button" onClick={() => add(one)} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-[13px] text-ink hover:bg-soft focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:min-h-11">
                  <Glyph name={GLYPHS[one]} className="size-4 text-muted" />
                  {texts.kinds[one]}
                </button>
              ))}
            </div>
            <div role="group" aria-label={texts.list} className="flex flex-col gap-0.5 max-md:hidden">
              <span className={CAPTION}>{texts.list}</span>
              {[undefined, ...Object.keys(parts)].map((one) => {
                const what = one === undefined ? undefined : parts[one]?.kind;
                const isOn = one === undefined ? chosen.length === 0 : chosen.includes(one);
                return (
                  <button
                    key={one ?? ''}
                    type="button"
                    aria-pressed={isOn}
                    onClick={(e) => pickInList(one, e.shiftKey || e.ctrlKey || e.metaKey)}
                    className={`flex min-h-7 min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-xs focus-visible:outline-2 focus-visible:outline-brand ${isOn ? 'bg-soft font-bold text-navy' : 'text-ink hover:bg-soft'}`}
                  >
                    {what && <Glyph name={GLYPHS[what]} className="size-3.5 flex-none text-muted" />}
                    <span className="truncate">{one ?? texts.whole}</span>
                    {one !== undefined && parts[one]?.group !== undefined && <span className="ml-auto truncate pl-1 text-[10px] font-normal text-muted">{parts[one].group}</span>}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_auto] gap-2">
            <ElementBoard {...{ svg, error, parts, chosen }} onChoose={setPicked} onParts={setParts} onRemove={remove} onSize={resize} />
            <div className="mx-auto w-full max-w-md">
              <span className={CAPTION}>{texts.stretch}</span>
              <NumberSlider id="element-stretch" label={texts.stretch} min={100} max={250} step={5} unit="%" value={stretch} usual={100} onChange={(n) => setStretch(n ?? 100)} />
            </div>
          </div>
          <div className={CARD}>
            {only !== undefined && parts[only] ? (
              <PartFields
                key={only}
                name={only}
                part={parts[only]}
                parts={parts}
                onPart={(part, mode) => setParts({ [only]: part }, mode)}
                onRename={(to) => saveParts(renamedPart(parts, only, to)) && setPicked([to])}
                onUngroup={ungrouped && ungroup}
                onRemove={() => remove([only])}
              />
            ) : chosen.length > 1 ? (
              <div className="flex flex-col gap-3">
                <b className="text-[13px] text-navy">{texts.several(chosen.length)}</b>
                <p className="m-0 text-xs leading-[1.5] text-muted">{texts.severalHint}</p>
                {groupable(parts, chosen).length < chosen.length && <p className="m-0 text-xs leading-[1.5] text-muted">{texts.portsApart}</p>}
                <div className="flex flex-wrap gap-2">
                  {grouped && <Button onClick={group}>{texts.group}</Button>}
                  {ungrouped && <Button onClick={ungroup}>{texts.ungroup}</Button>}
                  <Button variant="danger" onClick={() => remove(chosen)}>
                    {texts.remove}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <b className="text-[13px] text-navy">{texts.whole}</b>
                <p className="m-0 text-xs leading-[1.5] text-muted">{texts.wholeHint}</p>
                <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
                  {FIELDS[fieldSetFor(kind, 'node')]
                    .filter(({ k }) => WHOLE_FIELDS.has(k))
                    .map((def) => (
                      <FieldControl key={def.k} def={def} idPrefix="element" obj={template} vocab={vocab} refs={[]} inStyle set={(key, value, typing) => void save({ ...template, [key]: value ?? null }, typing ? 'coalesce' : 'push')} rename={() => undefined} />
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </PaintColors>
  );
}

/** The drawing view of an element, over the editor. */
export function ElementEditor() {
  const open = useElementEditor((s) => s.open);
  const file = useFileDoc();
  const page = useDoc((s) => s.page);
  const titleId = useId();
  const level = open && file ? panelLevels(file, page).find((one) => one.level === open.level) : undefined;
  const template = open && level ? definitionsIn(level.place.owner).templates?.[open.name] : undefined;
  const isGone = open !== undefined && template === undefined;
  // It can go away under the view: an undo, or another person.
  useEffect(() => {
    if (isGone) closeElement();
  }, [isGone]);
  return (
    <Dialog open={open !== undefined && !isGone} onClose={closeElement} labelledBy={titleId} className="h-[min(780px,94dvh)] max-h-none w-[min(1240px,96vw)] max-w-none">
      {open && file && level && template && <EditorBody key={`${open.level} ${open.name}`} name={open.name} level={level} template={template} paged={isPagesDoc(file)} titleId={titleId} />}
    </Dialog>
  );
}

import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { docKind } from 'oak-format/engine/model/ops.js';
import { definitionsIn, NO_DEFINITIONS } from 'oak-format/engine/model/look/definitions.js';
import type { Template } from 'oak-format/engine/model/four/types.js';
import type { Json, JsonObject, VisualKind } from 'oak-format/engine/model/model.js';
import { classValue } from '../../../../src/model/look/edit.ts';
import { defineTemplate } from '../../store/four-commands';
import type { HistoryMode } from '../../store/doc';
import { useWorkspace } from '../../store/workspace';
import { EffectsSection } from '../inspector/EffectsSection';
import { FieldControl } from '../inspector/FieldControl';
import { FIELDS, fieldSetFor } from '../inspector/fields';
import { Section } from '../inspector/InspectorParts';
import { fieldSetter, type SetLook } from '../inspector/look-target';
import { BoxMotionSection } from '../inspector/OwnMotionField';
import { TextStyleSection } from '../inspector/TextStyleSection';
import { isVisualKind } from '../shell/kinds';
import { DefinitionsPanel } from '../shell/DefinitionsPanel';
import { ClassField } from './ClassField';
import { DefinitionHead, DefinitionName, UsedIn } from './DefinitionParts';
import { useTemplatesPanel } from './four-store';
import { countFour, FourBody, type OpenFour } from './FourBody';
import { useLevelDefinitions, useWrittenDefinitions } from './look';
import { ARCHITECTURE_ELEMENTS } from '../../../../src/elements/architecture.ts';
import { isElement, partsIn, partsOfBox } from '../../../../src/elements/element.ts';
import { elementsTexts } from '../../../../src/i18n/elements.ts';
import { addAtCenter } from '../canvas/actions';
import { blankElement, copyElement, elementItem, readable, setElements, takesElements } from '../elements/element-actions';
import { ElementPicture } from '../elements/ElementPicture';
import { drawElement } from '../elements/store';
import { Button } from '../ui/Button';
import { Glyph } from '../ui/Glyph';
import { IconButton } from '../ui/IconButton';
import { PaintColors } from './PaintPicker';

const { common, templates: texts } = fourPanelTexts();
const { takeOffHere } = inspectorTexts().styles;

const elements = elementsTexts();

function aboutElement(template: Template, places: number): string[] {
  const parts = Object.values(partsIn(template));
  const ports = parts.filter(({ kind }) => kind === 'port').length;
  return [...(parts.length > 0 ? [elements.parts(parts.length - ports), elements.ports(ports)] : [texts.fieldCount(Object.keys(template).length)]), common.places(places)];
}

const templatesIn = (owner: JsonObject): Readonly<Record<string, Template>> => definitionsIn(owner).templates ?? {};

const withFields = (template: Template, fields: Readonly<Record<string, Json>>): Template => Object.fromEntries(Object.entries({ ...template, ...fields }).filter(([, value]) => value !== null));

/** A template: its name and every field that it can give to a box, with the controls of the inspector. */
function TemplateEditor({ name, value: template, level, paged, at, places, kind, onRename, onBack }: OpenFour<Template> & { kind: VisualKind }) {
  const vocab = useWorkspace((s) => s.vocab);
  const definitions = useLevelDefinitions(level, paged);
  const written = useWrittenDefinitions();
  const set: SetLook = (fields, mode: HistoryMode = 'push') => defineTemplate({ action: 'set', name, template: withFields(template, fields), ...at }, mode).changed;
  const look = { objs: [template], set, definitions };
  const canDraw = kind !== 'er';
  const draw = (): void => {
    if (isElement(template) || set({ parts: partsOfBox(template) })) drawElement({ name, level: level.level });
  };
  return (
    <PaintColors value={definitions.colors}>
      <DefinitionHead name={name} back={common.back} level={paged ? level.level : undefined} onBack={onBack} />
      <div className="px-3.5 pt-3">
        <DefinitionName id="template-name" label={texts.name} value={name} onRename={(to) => onRename(to, defineTemplate({ action: 'rename', name, to, ...at }))} />
      </div>
      {canDraw && (
        <div className="flex flex-col gap-2 px-3.5 pt-3">
          <ElementPicture template={template} definitions={written} kind={kind} title={readable(name)} className="h-28 w-full" />
          <Button variant="primary" onClick={draw}>
            {isElement(template) ? elements.draw : elements.addParts}
          </Button>
        </div>
      )}
      <Section id="templateFields" title={texts.fields}>
        <p className="m-0 pb-2 text-[11px] leading-4 text-muted">{texts.fieldsHint}</p>
        <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
          {FIELDS[fieldSetFor(kind, 'node')]
            .filter(({ k }) => k !== 'id')
            .map((def) => (
              <FieldControl key={def.k} def={def} obj={template} vocab={vocab} refs={[]} inStyle takeOff={takeOffHere(def.label)} set={fieldSetter(set)} rename={() => undefined} />
            ))}
        </div>
      </Section>
      <ClassField ids={[name]} objs={[template]} definitions={definitions} set={(names) => void set({ class: classValue(names) ?? null })} />
      <TextStyleSection {...look} />
      <EffectsSection {...look} turns={false} inStyle takeOff={takeOffHere} />
      <BoxMotionSection {...look} roles={['node']} />
      <UsedIn title={common.usedIn} places={places} none={texts.notUsed} />
    </PaintColors>
  );
}

/** What an element looks like, in its row. */
function RowPicture({ name, template, kind }: { name: string; template: Template; kind: VisualKind }) {
  const definitions = useWrittenDefinitions();
  return <ElementPicture template={template} definitions={definitions} kind={kind} title={readable(name)} className="h-11 w-20 flex-none" />;
}

/** The ready set: each one goes to the diagram, or to the file as a copy to change. */
function ReadySet({ kind }: { kind: VisualKind }) {
  const { set } = elements;
  return (
    <Section id="readyElements" title={set.title}>
      <p className="m-0 pb-2 text-xs leading-[1.55] text-muted">{set.hint}</p>
      <ul aria-label={set.title} className="m-0 grid list-none grid-cols-2 gap-1.5 p-0">
        {ARCHITECTURE_ELEMENTS.map((name, i) => {
          const element = setElements()[i];
          return element ? (
            <li key={name} className="relative">
              <button
                type="button"
                aria-label={set.use(element.title)}
                title={set.use(element.title)}
                onClick={() => addAtCenter(elementItem(element))}
                className="flex w-full cursor-pointer flex-col items-center gap-1 rounded-lg border border-line bg-white p-1.5 text-[11px] font-semibold text-navy hover:border-steel hover:bg-soft focus-visible:outline-2 focus-visible:outline-brand"
              >
                <ElementPicture template={element.template} definitions={NO_DEFINITIONS} kind={kind} title={element.title} className="h-14 w-full" />
                {element.title}
              </button>
              <IconButton label={set.copy(element.title)} onClick={() => copyElement(name)} className="absolute! right-0.5 bottom-0.5">
                <Glyph name="rename" className="size-3.5" />
              </IconButton>
            </li>
          ) : null;
        })}
      </ul>
    </Section>
  );
}

/** The templates of the open file and of the page on the canvas. */
export function TemplatesPanel() {
  const isEditing = useTemplatesPanel((s) => s.editing !== undefined);
  return (
    <DefinitionsPanel title={texts.title} count={(file, page) => texts.count(countFour(file, page, templatesIn))} imported={common.imported}>
      {(open) => {
        const shown = open.view && open.view.kind !== 'file' ? docKind(open.view.doc) : undefined;
        const kind = isVisualKind(shown) ? shown : 'flow';
        const canDraw = kind !== 'er';
        return (
          <>
          <FourBody
            open={open}
            kind="templates"
            usePanel={useTemplatesPanel}
            texts={texts}
            listOf={templatesIn}
            make={(name, at) => {
              const made = defineTemplate({ action: 'set', name, template: canDraw ? blankElement() : {}, ...at });
              if (made.changed && canDraw) drawElement({ name, level: at.level ?? 'file' });
              return made;
            }}
            sampleOf={(name, template) => (canDraw ? <RowPicture name={name} template={template} kind={kind} /> : null)}
            aboutOf={(template, places) => aboutElement(template, places)}
          >
            {(template) => <TemplateEditor {...template} kind={kind} />}
          </FourBody>
          {!isEditing && !open.locked && takesElements(open.view && open.view.kind !== 'file' ? open.view.doc : undefined) && <ReadySet kind={kind} />}
          </>
        );
      }}
    </DefinitionsPanel>
  );
}

import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { docKind } from 'oak-format/engine/model/ops.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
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
import { useLevelDefinitions } from './look';
import { PaintColors } from './PaintPicker';

const { common, templates: texts } = fourPanelTexts();
const { takeOffHere } = inspectorTexts().styles;

const templatesIn = (owner: JsonObject): Readonly<Record<string, Template>> => definitionsIn(owner).templates ?? {};

const withFields = (template: Template, fields: Readonly<Record<string, Json>>): Template => Object.fromEntries(Object.entries({ ...template, ...fields }).filter(([, value]) => value !== null));

/** A template: its name and every field that it can give to a box, with the controls of the inspector. */
function TemplateEditor({ name, value: template, level, paged, at, places, kind, onRename, onBack }: OpenFour<Template> & { kind: VisualKind }) {
  const vocab = useWorkspace((s) => s.vocab);
  const definitions = useLevelDefinitions(level, paged);
  const set: SetLook = (fields, mode: HistoryMode = 'push') => defineTemplate({ action: 'set', name, template: withFields(template, fields), ...at }, mode).changed;
  const look = { objs: [template], set, definitions };
  return (
    <PaintColors value={definitions.colors}>
      <DefinitionHead name={name} back={common.back} level={paged ? level.level : undefined} onBack={onBack} />
      <div className="px-3.5 pt-3">
        <DefinitionName id="template-name" label={texts.name} value={name} onRename={(to) => onRename(to, defineTemplate({ action: 'rename', name, to, ...at }))} />
      </div>
      <Section title={texts.fields}>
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

/** The templates of the open file and of the page on the canvas. */
export function TemplatesPanel() {
  return (
    <DefinitionsPanel title={texts.title} count={(file, page) => texts.count(countFour(file, page, templatesIn))} imported={common.imported}>
      {(open) => {
        const shown = open.view && open.view.kind !== 'file' ? docKind(open.view.doc) : undefined;
        const kind = isVisualKind(shown) ? shown : 'flow';
        return (
          <FourBody
            open={open}
            kind="templates"
            usePanel={useTemplatesPanel}
            texts={texts}
            listOf={templatesIn}
            make={(name, at) => defineTemplate({ action: 'set', name, template: {}, ...at })}
            sampleOf={() => null}
            aboutOf={(template, places) => `${texts.fieldCount(Object.keys(template).length)} · ${common.places(places)}`}
          >
            {(template) => <TemplateEditor {...template} kind={kind} />}
          </FourBody>
        );
      }}
    </DefinitionsPanel>
  );
}

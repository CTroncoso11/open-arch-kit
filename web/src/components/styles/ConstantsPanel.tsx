import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { defineValue } from '../../store/four-commands';
import { DefinitionsPanel } from '../shell/DefinitionsPanel';
import { Field } from '../ui/Field';
import { TextInput } from '../ui/TextInput';
import { DefinitionHead, DefinitionName, UsedIn } from './DefinitionParts';
import { useConstantsPanel } from './four-store';
import { countFour, FourBody, type OpenFour } from './FourBody';

const { common, values: texts } = fourPanelTexts();

const valuesIn = (owner: JsonObject): Readonly<Record<string, string>> => definitionsIn(owner).values ?? {};

function ValueEditor({ name, value, level, paged, at, places, onRename, onBack }: OpenFour<string>) {
  return (
    <>
      <DefinitionHead name={`{{${name}}}`} back={common.back} level={paged ? level.level : undefined} onBack={onBack} />
      <div className="flex flex-col gap-3 px-3.5 pt-3">
        <DefinitionName id="value-name" label={texts.name} value={name} onRename={(to) => onRename(to, defineValue({ action: 'rename', name, to, ...at }))} />
        <Field label={texts.value} htmlFor="value-text">
          <TextInput id="value-text" value={value} placeholder={texts.placeholder} onCommit={(next) => void defineValue({ action: 'set', name, value: next, ...at }, 'coalesce')} />
        </Field>
      </div>
      <UsedIn title={common.usedIn} places={places} none={texts.notUsed} />
    </>
  );
}

/** The constants of the open file and of the page on the canvas. */
export function ConstantsPanel() {
  return (
    <DefinitionsPanel title={texts.title} count={(file, page) => texts.count(countFour(file, page, valuesIn))} imported={common.imported}>
      {(open) => (
        <FourBody
          open={open}
          kind="values"
          usePanel={useConstantsPanel}
          texts={texts}
          listOf={valuesIn}
          make={(name, at) => defineValue({ action: 'set', name, value: '', ...at })}
          sampleOf={() => null}
          aboutOf={(value, places) => `${value || texts.noValue} · ${common.places(places)}`}
        >
          {(value) => <ValueEditor {...value} />}
        </FourBody>
      )}
    </DefinitionsPanel>
  );
}

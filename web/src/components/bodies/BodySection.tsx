import { bodiesPanelTexts } from '../../../../src/i18n/bodies-panel.ts';
import type { Body } from 'oak-format/engine/model/data/types.js';
import type { Json } from 'oak-format/engine/model/model.js';
import { runUi } from '../../commands/run';
import { openData } from '../data/store';
import { DefinitionSelect } from '../inspector/DefinitionSelect';
import { Section } from '../inspector/InspectorParts';
import { useDefinitions, type StyleLevel } from '../styles/look';
import { BodyViewer } from './BodyViewer';
import { runBody } from './commands';

/** What carries a body, as `body_edit` names it. */
type BodyHolder = { connection: string } | { message: string } | { endpoint: string };

interface CarriedBodyProps {
  /** The name of the body it carries. */
  value?: Json | undefined;
  /** The bodies that it can name. */
  bodies: Readonly<Record<string, Body>>;
  /** Where they are, when it is not as the page on the canvas sees them. */
  level?: StyleLevel;
  onChange: (name: string | undefined) => void;
}

/** The body that something carries, to choose it, to read it and to change it. */
export function CarriedBody({ value, bodies, level, onChange }: CarriedBodyProps) {
  const texts = bodiesPanelTexts();
  const name = typeof value === 'string' ? value : undefined;
  const body = name !== undefined && Object.hasOwn(bodies, name) ? bodies[name] : undefined;
  return (
    <Section id="carriedBody" title={texts.carried}>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
          <DefinitionSelect
            id="f-body"
            label={texts.which}
            names={Object.keys(bodies).map((known) => ({ value: known, label: known }))}
            value={name}
            blank={texts.none}
            empty={texts.empty}
            missing={texts.missing}
            see={texts.see}
            onSee={() => openData('body')}
            onChange={onChange}
          />
        </div>
        {name !== undefined && body && <BodyViewer key={name} body={body} name={name} level={level} onChange={(text) => runBody(name, level, { action: 'set', text })} />}
      </div>
    </Section>
  );
}

const NONE = {};

/** What a connection or a message carries. */
export function BodySection({ holder, value }: { holder: BodyHolder } & Pick<CarriedBodyProps, 'value'>) {
  const { bodies = NONE } = useDefinitions();
  return <CarriedBody value={value} bodies={bodies} onChange={(next) => void runUi('body_edit', next === undefined ? { action: 'detach', ...holder } : { action: 'attach', name: next, ...holder })} />;
}

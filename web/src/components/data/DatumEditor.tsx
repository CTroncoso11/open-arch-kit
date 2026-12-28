import { useEffect, useRef, type ReactNode } from 'react';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import { useDoc, useFileDoc } from '../../store/doc';
import { BodyDetail } from '../bodies/BodyDetail';
import { ValueEditor } from '../cases/ValueEditor';
import { iconsOf } from '../packets/packet-data';
import { PacketEditor } from '../packets/PacketEditor';
import { panelLevels, useDefinitions } from '../styles/look';
import { DEFINED_LISTS } from './commands';
import { isReplaced } from './data-presses';
import { EndpointEditor } from './EndpointEditor';
import { sameDatum, type DatumKey } from './kinds';
import { definedPlaces } from './places';
import { useDataPanel } from './store';
import { TableEditor } from './TableEditor';

const NONE = {};

interface DatumEditorProps {
  datum: DatumKey;
  locked: boolean;
  /** It is called or it is in another way now. */
  onKey: (key: DatumKey) => void;
  onRemoved: () => void;
}

interface DefinedProps extends Omit<DatumEditorProps, 'datum'> {
  datum: Extract<DatumKey, { name: string; level: unknown }>;
}

/** The editor of what the file, or the page on the canvas, defines with a name. */
function Defined({ datum, locked, onKey, onRemoved }: DefinedProps): ReactNode {
  const file = useFileDoc();
  const page = useDoc((s) => s.page);
  const { colors, icons = NONE, bodies = NONE } = useDefinitions();
  const { kind, name } = datum;
  const levels = file ? panelLevels(file, page) : [];
  const level = levels.find((found) => found.level === datum.level);
  if (!file || !level) return null;
  const { packets = {}, bodies: ownBodies = {}, datasets = {} } = definitionsIn(level.place.owner);
  const places = (): string[] => definedPlaces(file, level.place.at, DEFINED_LISTS[kind], name);
  const common = { name, locked, places, onRename: (to: string) => onKey({ ...datum, name: to }), onRemoved };
  const packet = Object.hasOwn(packets, name) ? packets[name] : undefined;
  const body = Object.hasOwn(ownBodies, name) ? ownBodies[name] : undefined;
  const set = Object.hasOwn(datasets, name) ? datasets[name] : undefined;
  // What is for all the pages does not see what only this page has.
  const seen = level.level === 'file' && isPagesDoc(file) ? { colors: level.colors, icons: iconsOf(level), bodies: ownBodies } : { colors, icons, bodies };
  if (kind === 'packet') return packet && <PacketEditor {...common} {...seen} packet={packet} file={file} level={level} />;
  if (kind === 'body') return body && <BodyDetail {...common} body={body} bodies={bodies} level={level.level} />;
  return set && <TableEditor {...common} set={set} level={level.level} isReplaced={isReplaced(datum)} />;
}

/** Every kind of datum is edited here: inside its row in the panel, and in the properties of a box. */
export function DatumEditor({ datum, ...rest }: DatumEditorProps) {
  const editor = useRef<HTMLDivElement>(null);
  const made = useDataPanel((s) => s.made);
  const isNew = sameDatum(made, datum);
  useEffect(() => {
    if (!isNew) return;
    // The first field of each editor is its name, written over at once.
    const name = editor.current?.querySelector('input');
    name?.focus();
    name?.select();
    useDataPanel.getState().setMade(undefined);
  }, [isNew]);
  return (
    <div ref={editor} className="min-w-0">
      {datum.kind === 'value' ? <ValueEditor caseId={datum.caseId} name={datum.name} {...rest} /> : datum.kind === 'endpoint' ? <EndpointEditor box={datum.box} id={datum.id} {...rest} /> : <Defined datum={datum} {...rest} />}
    </div>
  );
}

import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { DATA_LIMITS } from 'oak-format/engine/model/data/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { openData } from '../data/store';
import { useDefinitions } from '../styles/look';
import { Checkbox } from '../ui/Checkbox';
import { LinkButton } from '../ui/LinkButton';
import { DefinitionSelect } from './DefinitionSelect';
import { FieldControl } from './FieldControl';
import { Section } from './InspectorParts';
import { fieldsOf, setFields } from './set-fields';
import { Row } from './ToggleGroup';

const texts = inspectorTexts().liveTable;

const DEFAULT_COLUMNS = 4;

/** The rows of a dataset inside a box or a `table` shape; `rowsKey` is where each one says how many. */
export function LiveTableSection({ id, obj, rowsKey }: { id: string; obj: JsonObject; rowsKey: 'rows' | 'tableRows' }) {
  const { datasets = {} } = useDefinitions();
  const name = typeof obj.table === 'string' ? obj.table : undefined;
  const dataset = name !== undefined && Object.hasOwn(datasets, name) ? datasets[name] : undefined;
  const columns = dataset?.columns.map((column) => column.name) ?? [];
  const usual = columns.slice(0, DEFAULT_COLUMNS);
  const shown = Array.isArray(obj.show) ? obj.show.filter((column): column is string => typeof column === 'string') : usual;
  const toggle = (column: string, on: boolean): void => {
    const next = columns.filter((known) => (known === column ? on : shown.includes(known)));
    if (next.length === 0) return;
    setFields(id, { show: next.join('\n') === usual.join('\n') ? null : next });
  };
  const open = (): void => openData('table');
  return (
    <Section id="liveTable" title={texts.title} empty={name === undefined}>
      <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
        {Object.keys(datasets).length === 0 && name === undefined ? (
          <div className="col-span-2 flex flex-col gap-1">
            <p className="m-0 text-xs text-muted">{texts.empty}</p>
            <LinkButton onClick={open}>{texts.create}</LinkButton>
          </div>
        ) : (
          <DefinitionSelect
            id="f-table"
            label={texts.dataset}
            names={Object.entries(datasets).map(([value, { title }]) => ({ value, label: title ?? value }))}
            value={name}
            blank={texts.none}
            empty={texts.empty}
            missing={texts.missing}
            see={texts.edit}
            onSee={open}
            onChange={(table) => void setFields(id, { table: table ?? null, show: null, ...(table === undefined ? { [rowsKey]: null } : {}) })}
          />
        )}
        {dataset && (
          <>
            <Row title={texts.columns}>
              <div role="group" aria-label={texts.columns} className="flex flex-wrap gap-x-3 gap-y-1">
                {columns.map((column) => (
                  <Checkbox key={column} label={column} checked={shown.includes(column)} onChange={(on) => toggle(column, on)} className="max-w-full overflow-hidden text-ink pointer-coarse:min-h-11" />
                ))}
              </div>
            </Row>
            <FieldControl def={{ k: rowsKey, label: texts.rows, t: 'num', min: 1, max: DATA_LIMITS.tableRows, step: 1, placeholder: '5' }} obj={obj} vocab={undefined} refs={[]} set={fieldsOf(id)} rename={() => undefined} />
          </>
        )}
      </div>
    </Section>
  );
}

import { useId } from 'react';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { edgeAt } from 'oak-format/engine/model/ops.js';
import {
  keyEndColumns,
  keyEntitiesOf,
  keyPairs,
  keyRelationOf,
  keyRole,
  primaryKey,
  type KeyEntity,
  type KeyPair,
} from 'oak-format/engine/model/er/keys.js';
import { edgeRef, runUi } from '../../commands/run';
import { Button } from '../ui/Button';
import { CAPTION } from '../ui/Field';
import { Select, type SelectOption } from '../ui/Select';
import { Glyph } from '../ui/Glyph';
import { Note } from './InspectorParts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

function childNames(entity: KeyEntity | undefined): string[] {
  return entity?.columns.map((column) => column.name) ?? [];
}

function parentNames(entity: KeyEntity | undefined): string[] {
  if (!entity) return [];
  const pk = primaryKey(entity);
  const pkSet = new Set(pk);
  return [...pk, ...entity.columns.map((column) => column.name).filter((name) => !pkSet.has(name))];
}

function withMissing(names: readonly string[], selected: string): SelectOption[] {
  const options = names.map((value) => ({ value, label: value }));
  if (selected !== '' && !names.includes(selected)) options.push({ value: selected, label: texts.erKey.missing(selected) });
  return options;
}

function nextColumn(names: readonly string[], used: ReadonlySet<string>): string {
  return names.find((name) => !used.has(name)) ?? names[0] ?? '';
}

interface ErKeyFieldProps {
  doc: JsonObject;
  index: number;
  label?: string;
}

export function ErKeyField({ doc, index, label = texts.field.foreignKey }: ErKeyFieldProps) {
  const idPrefix = useId();
  const relation = edgeAt(doc, index);
  if (!relation) return null;

  const rel = keyRelationOf(relation);
  const role = keyRole(rel);
  const heading = <span className={CAPTION}>{label}</span>;

  if (!role) {
    return (
      <div className="col-span-2 flex min-w-0 flex-col gap-2" role="group" aria-label={label}>
        {heading}
        <Note>{texts.erKey.manyToMany}</Note>
      </div>
    );
  }

  const entities = keyEntitiesOf(doc);
  const childId = rel[role.child];
  const parentId = rel[role.parent];
  const child = childNames(entities.get(childId));
  const parent = parentNames(entities.get(parentId));
  const pairs = keyPairs(rel);
  const rows = pairs ?? [];

  const change = (next: readonly KeyPair[]): void => {
    runUi('relation_key', { id: edgeRef(index), action: 'set', ...keyEndColumns(role, next) });
  };

  const setChild = (at: number, name: string): void => {
    change(rows.map((pair, i) => (i === at ? { ...pair, child: name } : pair)));
  };

  const setParent = (at: number, name: string): void => {
    change(rows.map((pair, i) => (i === at ? { ...pair, parent: name } : pair)));
  };

  const addPair = (): void => {
    const usedChild = new Set(rows.map((pair) => pair.child));
    const usedParent = new Set(rows.map((pair) => pair.parent));
    change([...rows, { child: nextColumn(child, usedChild), parent: nextColumn(parent, usedParent) }]);
  };

  const removePair = (at: number): void => {
    if (rows.length <= 1) return;
    change(rows.filter((_, i) => i !== at));
  };

  return (
    <div className="col-span-2 flex min-w-0 flex-col gap-2" role="group" aria-label={label}>
      {heading}
      <p className="text-xs text-navy">
        {texts.erKey.holds(childId, parentId)}
      </p>
      {pairs === undefined ? (
        <Note>{texts.erKey.noColumns}</Note>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            {pairs.map((pair, i) => (
              <div key={i} className="flex min-w-0 items-center gap-1.5">
                <label htmlFor={`${idPrefix}-child-${i}`} className="sr-only">
                  {texts.erKey.childColumn(i + 1)}
                </label>
                <Select
                  id={`${idPrefix}-child-${i}`}
                  className="min-w-0 flex-1"
                  value={pair.child}
                  options={withMissing(child, pair.child)}
                  onChange={(value) => setChild(i, value)}
                />
                <span aria-hidden="true" className="flex-none text-xs text-muted">
                  <Glyph name="right" className="size-3.5" />
                </span>
                <label htmlFor={`${idPrefix}-parent-${i}`} className="sr-only">
                  {texts.erKey.parentColumn(i + 1)}
                </label>
                <Select
                  id={`${idPrefix}-parent-${i}`}
                  className="min-w-0 flex-1"
                  value={pair.parent}
                  options={withMissing(parent, pair.parent)}
                  onChange={(value) => setParent(i, value)}
                />
                <Button
                  variant="ghost"
                  className="w-7 flex-none px-0"
                  aria-label={texts.erKey.removeColumn(i + 1)}
                  disabled={pairs.length <= 1}
                  onClick={() => removePair(i)}
                >
                  <Glyph name="remove" className="size-4" />
                </Button>
              </div>
            ))}
          </div>
          <Button className="self-start" onClick={addPair}>
            <Glyph name="add" className="size-4" />
            {texts.erKey.addColumn}
          </Button>
        </>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Button onClick={() => runUi('relation_key', { id: edgeRef(index), action: 'auto' })}>{texts.erKey.link}</Button>
        {pairs !== undefined && (
          <Button variant="danger" onClick={() => runUi('relation_key', { id: edgeRef(index), action: 'clear' })}>
            {texts.erKey.unlink}
          </Button>
        )}
      </div>
    </div>
  );
}

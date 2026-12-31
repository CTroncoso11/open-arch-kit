import { useEffect } from 'react';
import type { Json, JsonObject, PartDiagramType } from 'oak-format/engine/model/model.js';
import { PARTS } from '../../spec/parts';
import { getAt, objectAt, patchAt, joinPath } from 'oak-format/engine/model/path.js';
import { runUi } from '../../commands/run';
import { useSelection } from '../../store/selection';
import { useWorkspace } from '../../store/workspace';
import { deleteSelection, duplicateSelection } from '../canvas/actions';
import { Button } from '../ui/Button';
import { applyEdit } from './edit';
import { dressPieces } from 'oak-format/engine/model/look/pieces.js';
import { PageLookSections, WholeLook } from './DressSections';
import { FieldControl } from './FieldControl';
import { Actions, Note, Section, Shell } from './InspectorParts';
import { PART_VIEWS } from './parts';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

interface PartInspectorProps {
  doc: JsonObject;
  kind: PartDiagramType;
  fallback: string;
}

function PartActions({ duplicable }: { duplicable: boolean }) {
  return (
    <Actions>
      {duplicable && <Button onClick={duplicateSelection}>{texts.common.duplicate}</Button>}
      <Button variant="danger" onClick={deleteSelection}>
        {texts.common.remove}
      </Button>
    </Actions>
  );
}

function PartEditor({ doc, kind, path, obj }: { doc: JsonObject; kind: PartDiagramType; path: string; obj: JsonObject }) {
  const vocab = useWorkspace((s) => s.vocab);
  const parts = PARTS[kind];
  const view = PART_VIEWS[kind][parts.role(doc, path) ?? 'root'] ?? PART_VIEWS[kind].root;

  const setValue = (key: string, value: Json | undefined, typing: boolean): void => {
    applyEdit((d) => patchAt(d, path, { [key]: value }), typing);
  };

  const rename = (key: string, raw: string): void => {
    runUi('part_rename', { id: path === '' ? '.' : path, key, to: raw.trim() });
  };

  if (!view) return null;
  const Extra = view.extra;
  const dressed = path === '' ? undefined : dressPieces(doc).find((piece) => joinPath(...piece.path) === path);
  return (
    <>
      {view.fields.length > 0 && (
        <div className="grid grid-cols-2 gap-x-2 gap-y-2.5 px-3.5">
          {view.fields.map((def) => (
            <FieldControl
              key={def.k}
              def={def}
              obj={obj}
              vocab={vocab}
              refs={def.t === 'ref' || def.t === 'refs' ? parts.refs(doc, path, def.k) : []}
              set={setValue}
              rename={(raw) => rename(def.k, raw)}
            />
          ))}
        </div>
      )}
      {Extra && <Extra doc={doc} path={path} />}
      {dressed && <WholeLook at={path} obj={obj} role={dressed.role} />}
      {path === '' && <PageLookSections />}
      {path !== '' && <PartActions duplicable={view.duplicable !== false} />}
      {view.hint && (
        <Section id="shortcuts" title={texts.common.shortcuts}>
          <Note>{view.hint}</Note>
        </Section>
      )}
    </>
  );
}

/** Inspector of the drawings made of parts (sequence, mind map, gantt, git, chart, wireframe, Sankey and topic): the selection holds JSON paths. */
export function PartInspector({ doc, kind, fallback }: PartInspectorProps) {
  const selection = useSelection((s) => s.selection);
  const parts = PARTS[kind];
  const ids = selection.kind === 'node' ? selection.ids : [];
  const path = ids.length === 1 ? (ids[0] ?? '') : '';
  const stale = path !== '' && (parts.role(doc, path) === undefined || (getAt(doc, path) === undefined && !parts.isNamedOnly?.(doc, path)));

  useEffect(() => {
    if (stale) useSelection.getState().clear();
  }, [stale]);

  if (ids.length > 1) {
    return (
      <Shell tag={texts.common.selection} name={texts.common.elements(ids.length)}>
        <PartActions duplicable />
      </Shell>
    );
  }
  const at = stale ? '' : path;
  const view = PART_VIEWS[kind][parts.role(doc, at) ?? 'root'];
  return (
    <Shell tag={view?.tag ?? texts.common.diagram} name={parts.name(doc, at) || fallback}>
      <PartEditor key={at} doc={doc} kind={kind} path={at} obj={objectAt(doc, at) ?? {}} />
    </Shell>
  );
}

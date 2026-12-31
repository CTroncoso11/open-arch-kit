import type { Vocab } from '../../api/schemas';
import { boxOfRow } from 'oak-format/engine/model/data/endpoint-names.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { lookElements } from 'oak-format/engine/model/look/elements.js';
import { findNode, findZone, graphKind, nodeIds } from 'oak-format/engine/model/ops.js';
import { withValues } from 'oak-format/engine/model/four/refs.js';
import type { SelectOption } from '../ui/Select';

export const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);

/** The constants of the file and of its packages, by name. */
export type Values = Readonly<Record<string, string>>;

/** A text as the drawing shows it, with the value of each constant in its place. */
export const asDrawn = (text: string, values: Values = {}): string => withValues(text, (name) => (Object.hasOwn(values, name) ? values[name] : undefined));

/** `findNode` for who asks about many boxes. It is of the diagram as it is now: do not keep it over a change. */
export function boxFinder(doc: JsonObject): (id: string) => JsonObject | undefined {
  if (graphKind(doc) === undefined) return (id) => findNode(doc, id);
  let boxes: Map<string, JsonObject> | undefined;
  return (id) => {
    if (boxes === undefined) {
      boxes = new Map();
      // A state with others inside is a group, and not one of these.
      const ids = new Set(nodeIds(doc));
      for (const { role, element } of lookElements(doc)) if (role === 'node' && typeof element.id === 'string' && ids.has(element.id) && !boxes.has(element.id)) boxes.set(element.id, element);
    }
    return boxes.get(id);
  };
}

/** The name a diagram shows for an id: its label or title, else the title of its technology. */
export function refNamer(doc: JsonObject, vocab: Vocab | undefined, values?: Values): (id: string) => string | undefined {
  const boxOf = boxFinder(doc);
  const named = (id: string): string | undefined => {
    const el = boxOf(id) ?? findZone(doc, id);
    if (!el) return undefined;
    return text(el.label) ?? text(el.title) ?? text(el.name) ?? vocab?.tech.find((t) => t.key === el.tech)?.title;
  };
  return (id) => {
    const box = boxOfRow(id);
    const name = named(id);
    if (name !== undefined) return asDrawn(name, values);
    // An end at a port: the box and the port.
    const owner = boxOf(id) || box === '' ? undefined : named(box);
    return owner === undefined ? undefined : `${asDrawn(owner, values)} · ${id.slice(box.length + 1)}`;
  };
}

/** `Etiqueta · id`, or the bare id when the element has no name of its own. */
export function refOption(id: string, name: string | undefined): SelectOption {
  return { value: id, label: name && name !== id ? `${name} · ${id}` : id };
}

import type { Vocab } from '../../api/schemas';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { findNode, findZone } from 'oak-format/engine/model/ops.js';
import { withValues } from 'oak-format/engine/model/four/refs.js';
import type { SelectOption } from '../ui/Select';

export const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);

/** The constants of the file and of its packages, by name. */
export type Values = Readonly<Record<string, string>>;

/** A text as the drawing shows it, with the value of each constant in its place. */
export const asDrawn = (text: string, values: Values = {}): string => withValues(text, (name) => (Object.hasOwn(values, name) ? values[name] : undefined));

/** The name a diagram shows for an id: its label or title, else the title of its technology. */
export function refNamer(doc: JsonObject, vocab: Vocab | undefined, values?: Values): (id: string) => string | undefined {
  const named = (id: string): string | undefined => {
    const el = findNode(doc, id) ?? findZone(doc, id);
    if (!el) return undefined;
    return text(el.label) ?? text(el.title) ?? text(el.name) ?? vocab?.tech.find((t) => t.key === el.tech)?.title;
  };
  return (id) => {
    const name = named(id);
    return name === undefined ? undefined : asDrawn(name, values);
  };
}

/** `Etiqueta · id`, or the bare id when the element has no name of its own. */
export function refOption(id: string, name: string | undefined): SelectOption {
  return { value: id, label: name && name !== id ? `${name} · ${id}` : id };
}

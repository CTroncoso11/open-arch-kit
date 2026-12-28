/* What Yjs knows of a list or an object of a document and its public types do not say; nothing of it is there outside Yjs. */

const field = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null && key in value ? (value as Readonly<Record<string, unknown>>)[key] : undefined);

const itemOf = (type: object): unknown => field(type, '_item');

/**
 * Id of the change a list or object was set after at its key (Yjs `_item.origin`): '' when the key was new, undefined
 * outside Yjs. Two creations with the same origin were made at once, without one knowing the other.
 */
export function originOf(type: object): string | undefined {
  const origin = field(itemOf(type), 'origin');
  if (origin === null) return '';
  return origin === undefined ? undefined : `${String(field(origin, 'client'))}:${String(field(origin, 'clock'))}`;
}

export const isDeleted = (type: object): boolean => field(itemOf(type), 'deleted') === true;

/** Whether another person put it in the document, not this copy of it. */
export const isByOther = (type: object): boolean => field(field(itemOf(type), 'id'), 'client') !== field(field(type, 'doc'), 'clientID');

/** The list or object that holds it, or held it when it was deleted. */
export function parentOf(type: object): object | undefined {
  const parent = field(itemOf(type), 'parent');
  return typeof parent === 'object' && parent !== null ? parent : undefined;
}

/** The key that a list or an object is at; undefined for the item of a list. */
export function keyOf(type: object): string | undefined {
  const key = field(itemOf(type), 'parentSub');
  return typeof key === 'string' ? key : undefined;
}

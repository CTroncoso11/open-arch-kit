import { isObject } from 'oak-format/engine/model/model.js';

/** The names of what a package has of one kind. */
export const entriesOf = (value: unknown): string[] => (isObject(value) ? Object.keys(value) : []);

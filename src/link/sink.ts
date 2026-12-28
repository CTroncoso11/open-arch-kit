import type { DocFormat, JsonObject } from '../sync/json-yjs.js';

export type { DocFormat };

/** A document on the server, as `GET /api/cloud/docs` lists it. */
export interface RemoteDoc {
  id: string;
  title: string;
  format: DocFormat;
  kind?: string | null;
  updatedAt?: string;
}

/** The next diagram, or a function that builds it from the live one (so changes made meanwhile are not lost). */
export type DocChange = JsonObject | ((current: JsonObject) => JsonObject);

/** Where the connector writes its diagrams: the collaborative server, or memory in tests. */
export interface DocSink {
  list(): Promise<RemoteDoc[]>;
  /** Creates a document and returns its id. */
  create(title: string, format: DocFormat, content: JsonObject): Promise<string>;
  /** Changes the title of `id` in the list and in its settings. */
  rename(id: string, title: string): Promise<void>;
  /** The diagram of document `id`. */
  read(id: string): Promise<JsonObject>;
  /** Sets the diagram of `id` (as participant "link") and merges `meta` into the document settings. */
  apply(id: string, next: DocChange, meta?: JsonObject): Promise<void>;
  /** Merges into the settings of `id` what `build` makes from its live diagram, leaving the diagram alone. */
  updateMeta(id: string, build: (current: JsonObject) => JsonObject): Promise<void>;
  close(): Promise<void>;
}

export const resolveChange = (change: DocChange, current: JsonObject): JsonObject => (typeof change === 'function' ? change(current) : change);

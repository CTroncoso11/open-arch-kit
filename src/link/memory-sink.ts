import type { JsonObject } from '../sync/json-yjs.js';
import { resolveChange, type DocChange, type DocFormat, type DocSink, type RemoteDoc } from './sink.js';

interface StoredDoc extends RemoteDoc {
  content: JsonObject;
  meta: JsonObject;
}

/** A DocSink kept in memory, for tests. */
export class MemorySink implements DocSink {
  readonly docs = new Map<string, StoredDoc>();
  /** Every call, in order, so tests can check what the connector did. */
  readonly calls: string[] = [];
  private next = 1;

  async list(): Promise<RemoteDoc[]> {
    this.calls.push('list');
    return [...this.docs.values()].map(({ id, title, format, kind, updatedAt }) => ({ id, title, format, kind, updatedAt }));
  }

  async create(title: string, format: DocFormat, content: JsonObject): Promise<string> {
    const id = `doc-${this.next++}`;
    this.calls.push(`create ${id}`);
    const kind = typeof content.type === 'string' ? content.type : null;
    this.docs.set(id, { id, title, format, kind, updatedAt: new Date().toISOString(), content: structuredClone(content), meta: { format, title } });
    return id;
  }

  async rename(id: string, title: string): Promise<void> {
    this.calls.push(`rename ${id}`);
    const doc = this.get(id);
    doc.title = title;
    doc.meta = { ...doc.meta, title };
  }

  async read(id: string): Promise<JsonObject> {
    this.calls.push(`read ${id}`);
    return structuredClone(this.get(id).content);
  }

  async apply(id: string, next: DocChange, meta: JsonObject = {}): Promise<void> {
    this.calls.push(`apply ${id}`);
    const doc = this.get(id);
    doc.content = structuredClone(resolveChange(next, structuredClone(doc.content)));
    doc.meta = { ...doc.meta, ...structuredClone(meta) };
    doc.updatedAt = new Date().toISOString();
  }

  async updateMeta(id: string, build: (current: JsonObject) => JsonObject): Promise<void> {
    this.calls.push(`meta ${id}`);
    const doc = this.get(id);
    doc.meta = { ...doc.meta, ...structuredClone(build(structuredClone(doc.content))) };
  }

  async close(): Promise<void> {
    this.calls.push('close');
  }

  private get(id: string): StoredDoc {
    const doc = this.docs.get(id);
    if (!doc) throw new Error(`No existe el documento ${id}.`);
    return doc;
  }
}

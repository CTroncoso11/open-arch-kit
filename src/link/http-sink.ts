import * as Y from 'yjs';
import { CloudClient, type AwarenessUser, type SocketFactory } from '../cloud-client.js';
import { DOC_META, jsonSync, type JsonObject } from '../sync/json-yjs.js';
import { resolveChange, type DocChange, type DocFormat, type DocSink, type RemoteDoc } from './sink.js';

const sync = jsonSync(Y);
export const LINK_ORIGIN = 'link';

export interface HttpSinkOptions {
  /** Server origin, e.g. http://localhost:4900. */
  url: string;
  /** Personal token (cloud). Without it the sink logs in with `POST /api/cloud/auth/local` (local mode). */
  token?: string;
  /** How the connector shows up in the room. */
  user: AwarenessUser;
  fetch?: typeof fetch;
  socket?: SocketFactory;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

function setMeta(doc: Y.Doc, meta: JsonObject): void {
  const settings = doc.getMap(DOC_META);
  for (const [key, value] of Object.entries(meta)) settings.set(key, value);
}

/** The collaborative server: documents over REST, diagram changes over the document's y-websocket room. */
export class HttpSink implements DocSink {
  private readonly client: CloudClient;

  constructor(private readonly opts: HttpSinkOptions) {
    const { url, token, user, ...deps } = opts;
    this.client = new CloudClient(token ? { url, token } : { url }, { ...deps, name: user.name });
  }

  async list(): Promise<RemoteDoc[]> {
    return (await this.client.listDocs()).map(({ id, title, format, kind, updatedAt }) => ({ id, title, format, kind, updatedAt }));
  }

  create(title: string, format: DocFormat, content: JsonObject): Promise<string> {
    return this.client.createDoc(title, format, content);
  }

  rename(id: string, title: string): Promise<void> {
    return this.client.renameDoc(id, title);
  }

  read(id: string): Promise<JsonObject> {
    return this.client.inRoom(id, this.opts.user, (conn) => sync.readDoc(conn.doc));
  }

  apply(id: string, next: DocChange, meta: JsonObject = {}): Promise<void> {
    return this.client.inRoom(id, this.opts.user, async (conn) => {
      const doc = conn.doc;
      const merged = resolveChange(next, sync.readDoc(doc));
      doc.transact(() => {
        sync.setDoc(doc, merged, LINK_ORIGIN);
        setMeta(doc, meta);
      }, LINK_ORIGIN);
      await conn.flush();
    });
  }

  updateMeta(id: string, build: (current: JsonObject) => JsonObject): Promise<void> {
    return this.client.inRoom(id, this.opts.user, async (conn) => {
      const meta = build(sync.readDoc(conn.doc));
      conn.doc.transact(() => setMeta(conn.doc, meta), LINK_ORIGIN);
      await conn.flush();
    });
  }

  async close(): Promise<void> {
    this.client.logout();
  }
}

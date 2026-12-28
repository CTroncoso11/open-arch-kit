import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CallToolResultSchema, ElicitRequestSchema, type CallToolResult, type ElicitRequest, type ElicitResult } from '@modelcontextprotocol/sdk/types.js';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { AGENT_USER, type SocketFactory, type SocketHandlers } from '../cloud-client.js';
import { DOC_META, jsonSync, type JsonObject } from '../sync/json-yjs.js';
import { PROPOSAL_KEY } from '../sync/proposal.js';

/** Test doubles of the cloud MCP tools: an in-memory y-websocket room and the MCP call helpers. Only tests import this. */

export const SERVER = 'http://oak.test:4999';
export const DOC_ID = 'd1';
export const FLOW: JsonObject = {
  type: 'flow',
  title: 'Pedido',
  nodes: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  edges: [{ from: 'a', to: 'b' }],
};

const sync = jsonSync(Y);
const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;

export const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

export const frame = (type: number, write: (enc: encoding.Encoder) => void): Uint8Array => {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, type);
  write(enc);
  return encoding.toUint8Array(enc);
};

export const isAgent = (state: unknown): boolean => {
  if (typeof state !== 'object' || state === null || !('user' in state)) return false;
  const user: unknown = state.user;
  return typeof user === 'object' && user !== null && 'id' in user && 'name' in user && user.id === AGENT_USER.id && user.name === AGENT_USER.name;
};

export const agentState = (states: ReadonlyMap<number, unknown>): unknown => [...states.values()].find(isAgent);

/** An in-memory y-websocket server with one room, built on y-protocols like the real one. */
export class FakeServer {
  readonly doc = new Y.Doc();
  readonly awareness = new awarenessProtocol.Awareness(this.doc);
  readonly connections: Array<{ url: string; headers: Record<string, string> }> = [];
  /** Whether Claude was present in the room each time a document update reached the server. */
  readonly agentPresentOnUpdate: boolean[] = [];
  private readonly peers = new Map<object, (data: Uint8Array) => void>();

  constructor(content: JsonObject, proposal?: JsonObject) {
    this.awareness.setLocalState(null);
    sync.setDoc(this.doc, content);
    this.doc.getMap(DOC_META).set('format', 'json');
    if (proposal) this.doc.getMap(DOC_META).set(PROPOSAL_KEY, proposal);
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      this.agentPresentOnUpdate.push(this.hasAgent());
      this.broadcast(frame(MESSAGE_SYNC, (enc) => syncProtocol.writeUpdate(enc, update)), origin);
    });
  }

  hasAgent(): boolean {
    return [...this.awareness.getStates().values()].some(isAgent);
  }

  private broadcast(data: Uint8Array, except: unknown): void {
    for (const [peer, deliver] of this.peers) if (peer !== except) deliver(data);
  }

  private receive(peer: object, data: Uint8Array, deliver: (data: Uint8Array) => void): void {
    const dec = decoding.createDecoder(data);
    if (decoding.readVarUint(dec) === MESSAGE_SYNC) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MESSAGE_SYNC);
      syncProtocol.readSyncMessage(dec, enc, this.doc, peer);
      if (encoding.length(enc) > 1) deliver(encoding.toUint8Array(enc));
      return;
    }
    const update = decoding.readVarUint8Array(dec);
    awarenessProtocol.applyAwarenessUpdate(this.awareness, update, peer);
    this.broadcast(frame(MESSAGE_AWARENESS, (enc) => encoding.writeVarUint8Array(enc, update)), peer);
  }

  readonly socket: SocketFactory = (url: string, headers: Record<string, string>, on: SocketHandlers) => {
    this.connections.push({ url, headers });
    const peer = {};
    let alive = true;
    const deliver = (data: Uint8Array): void =>
      queueMicrotask(() => {
        if (alive) on.message(data);
      });
    queueMicrotask(() => {
      this.peers.set(peer, deliver);
      on.open();
      deliver(frame(MESSAGE_SYNC, (enc) => syncProtocol.writeSyncStep1(enc, this.doc)));
    });
    return {
      send: (data) => queueMicrotask(() => this.receive(peer, data, deliver)),
      close: () => {
        alive = false;
        queueMicrotask(() => {
          this.peers.delete(peer);
          on.close();
        });
      },
    };
  };

  destroy(): void {
    this.awareness.destroy();
  }
}

/** A person that answers the questions of the server. */
export type Person = (question: ElicitRequest) => ElicitResult | Promise<ElicitResult>;

/** A client of a server in the same process; closing it closes both. Without a person, it cannot ask. */
export async function connectClient(server: McpServer, person?: Person): Promise<Client> {
  const client = new Client({ name: 'tests', version: '0.0.0' }, { capabilities: person ? { elicitation: {} } : {} });
  if (person) client.setRequestHandler(ElicitRequestSchema, (question) => person(question));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

export async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<CallToolResult> {
  return CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
}

export const text = (res: CallToolResult): string => res.content.map((c) => (c.type === 'text' ? c.text : '')).join('');

import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, lt, lte, max } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import * as Y from 'yjs';
import { DB, type Db } from '../db/client.js';
import { docSnapshots, docUpdates, documents, versions } from '../db/schema.js';
import { newId } from '../ids.js';

export interface LoadedDoc {
  doc: Y.Doc;
  /** Last persisted update number. */
  seq: number;
  /** Updates stored after the latest snapshot. */
  sinceSnapshot: number;
  /** The last edit of the document, give or take the 30 s of TOUCH_MS. */
  updatedAt: Date | undefined;
}

export interface NewVersion {
  docId: string;
  name: string;
  auto: boolean;
  state: Uint8Array;
  userId: string | null;
}

/** What the history of a document has after some row. */
export interface StoredSince {
  updates: Uint8Array[];
  /** The last number of the history. */
  seq: number;
}

/** Writes of documents at a time: the pool has 10 connections, and when the writes wait for a lock the rest must still read. */
const WRITES_AT_ONCE = 6;

/**
 * Reads and writes the Yjs history of documents: snapshots, the updates after them, and versions. The database gives
 * each update its number, so two servers on it (a deploy that starts the new one before it stops the old one) never
 * write over each other: the numbers a server did not get are changes it has to read.
 */
@Injectable()
export class DocStore {
  private writing = 0;
  private readonly queue: (() => void)[] = [];

  constructor(@Inject(DB) private readonly db: Db) {}

  /** Runs `write` when there is a place for it. Who ends gives its place to the next one in the line. */
  private async inTurn<T>(write: () => Promise<T>): Promise<T> {
    if (this.writing < WRITES_AT_ONCE) this.writing += 1;
    else await new Promise<void>((ok) => this.queue.push(ok));
    try {
      return await write();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.writing -= 1;
    }
  }

  async load(docId: string): Promise<LoadedDoc> {
    const [row] = await this.db.select({ updatedAt: documents.updatedAt }).from(documents).where(eq(documents.id, docId)).limit(1);
    const { snapshot, updates, seq } = await this.history(docId, -1);
    const doc = new Y.Doc();
    doc.transact(() => {
      if (snapshot) Y.applyUpdate(doc, snapshot);
      for (const update of updates) Y.applyUpdate(doc, update);
    });
    return { doc, seq, sinceSnapshot: updates.length, updatedAt: row?.updatedAt };
  }

  /** What was stored after `seq`. */
  async since(docId: string, seq: number): Promise<StoredSince> {
    const { snapshot, updates, seq: last } = await this.history(docId, seq);
    return { updates: snapshot ? [snapshot, ...updates] : updates, seq: last };
  }

  /** The newest snapshot, when it is after `seq`, and the updates after both. All as of one moment: a compaction in between would hide a part. */
  private history(docId: string, seq: number): Promise<{ snapshot: Uint8Array | undefined; updates: Uint8Array[]; seq: number }> {
    return this.db.transaction(
      async (tx) => {
        const [snapshot] = await tx
          .select()
          .from(docSnapshots)
          .where(and(eq(docSnapshots.docId, docId), gt(docSnapshots.uptoSeq, seq)))
          .orderBy(desc(docSnapshots.uptoSeq))
          .limit(1);
        const from = snapshot?.uptoSeq ?? Math.max(seq, 0);
        const updates = await tx
          .select({ seq: docUpdates.seq, update: docUpdates.update })
          .from(docUpdates)
          .where(and(eq(docUpdates.docId, docId), gt(docUpdates.seq, from)))
          .orderBy(docUpdates.seq);
        return { snapshot: snapshot?.state, updates: updates.map((u) => u.update), seq: updates.at(-1)?.seq ?? from };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async exists(docId: string): Promise<boolean> {
    return (await this.db.$count(documents, eq(documents.id, docId))) > 0;
  }

  async initial(docId: string, state: Uint8Array, db = this.db): Promise<void> {
    await db.insert(docSnapshots).values({ docId, uptoSeq: 0, state });
  }

  /**
   * Stores one update (often several merged) and answers the number it got, or undefined when the document no longer
   * exists; `touch` also moves the document's last edit time.
   */
  async append(docId: string, update: Uint8Array, userId: string | null, touch: boolean): Promise<number | undefined> {
    return this.inTurn(() => this.db.transaction(async (tx) => {
      if (!(await this.hold(tx, docId, touch))) return undefined;
      const updates = tx.select({ last: max(docUpdates.seq) }).from(docUpdates).where(eq(docUpdates.docId, docId));
      const snapshots = tx.select({ last: max(docSnapshots.uptoSeq) }).from(docSnapshots).where(eq(docSnapshots.docId, docId));
      const seq = Math.max(0, ...(await unionAll(updates, snapshots)).map(({ last }) => last ?? 0)) + 1;
      await tx.insert(docUpdates).values({ docId, seq, update, userId });
      return seq;
    }));
  }

  /** Makes the other writers of the document wait until this transaction ends. False when it no longer exists. */
  private async hold(tx: Db, docId: string, touch: boolean): Promise<boolean> {
    const held = touch
      ? await tx.update(documents).set({ updatedAt: new Date() }).where(eq(documents.id, docId)).returning({ id: documents.id })
      : await tx.select({ id: documents.id }).from(documents).where(eq(documents.id, docId)).for('no key update');
    return held.length > 0;
  }

  async touch(docId: string): Promise<void> {
    await this.db.update(documents).set({ updatedAt: new Date() }).where(eq(documents.id, docId));
  }

  /**
   * Replaces the history up to `uptoSeq` with one snapshot `state`, which must hold all of it (and may already hold
   * more). What another server stored after stays. False when that server made a newer snapshot: `state` may lack a
   * part of it, so nothing changes.
   */
  async compact(docId: string, uptoSeq: number, state: Uint8Array): Promise<boolean> {
    return this.inTurn(() => this.db.transaction(async (tx) => {
      if (!(await this.hold(tx, docId, false))) return false;
      if ((await tx.$count(docSnapshots, and(eq(docSnapshots.docId, docId), gt(docSnapshots.uptoSeq, uptoSeq)))) > 0) return false;
      await tx.insert(docSnapshots).values({ docId, uptoSeq, state }).onConflictDoUpdate({ target: [docSnapshots.docId, docSnapshots.uptoSeq], set: { state } });
      await tx.delete(docUpdates).where(and(eq(docUpdates.docId, docId), lte(docUpdates.seq, uptoSeq)));
      await tx.delete(docSnapshots).where(and(eq(docSnapshots.docId, docId), lt(docSnapshots.uptoSeq, uptoSeq)));
      return true;
    }));
  }

  async saveVersion(v: NewVersion): Promise<string> {
    const id = newId();
    await this.db.insert(versions).values({ id, ...v });
    return id;
  }

  async setKind(docId: string, kind: string): Promise<void> {
    await this.db.update(documents).set({ kind }).where(eq(documents.id, docId));
  }
}

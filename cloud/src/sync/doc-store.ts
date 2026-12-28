import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, lt, lte } from 'drizzle-orm';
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
}

export interface NewVersion {
  docId: string;
  name: string;
  auto: boolean;
  state: Uint8Array;
  userId: string | null;
}

/** Reads and writes the Yjs history of documents: snapshots, the updates after them, and versions. */
@Injectable()
export class DocStore {
  constructor(@Inject(DB) private readonly db: Db) {}

  async load(docId: string): Promise<LoadedDoc> {
    const [snapshot] = await this.db
      .select()
      .from(docSnapshots)
      .where(eq(docSnapshots.docId, docId))
      .orderBy(desc(docSnapshots.uptoSeq))
      .limit(1);
    const from = snapshot?.uptoSeq ?? 0;
    const updates = await this.db
      .select({ seq: docUpdates.seq, update: docUpdates.update })
      .from(docUpdates)
      .where(and(eq(docUpdates.docId, docId), gt(docUpdates.seq, from)))
      .orderBy(docUpdates.seq);
    const doc = new Y.Doc();
    doc.transact(() => {
      if (snapshot) Y.applyUpdate(doc, snapshot.state);
      for (const u of updates) Y.applyUpdate(doc, u.update);
    });
    return { doc, seq: updates.at(-1)?.seq ?? from, sinceSnapshot: updates.length };
  }

  async exists(docId: string): Promise<boolean> {
    return (await this.db.$count(documents, eq(documents.id, docId))) > 0;
  }

  async initial(docId: string, state: Uint8Array): Promise<void> {
    await this.db.insert(docSnapshots).values({ docId, uptoSeq: 0, state });
  }

  /** Stores one update (often several merged); `touch` also moves the document's last edit time. */
  async append(docId: string, seq: number, update: Uint8Array, userId: string | null, touch: boolean): Promise<void> {
    if (!touch) {
      await this.db.insert(docUpdates).values({ docId, seq, update, userId });
      return;
    }
    await this.db.transaction(async (tx) => {
      await tx.insert(docUpdates).values({ docId, seq, update, userId });
      await tx.update(documents).set({ updatedAt: new Date() }).where(eq(documents.id, docId));
    });
  }

  async touch(docId: string): Promise<void> {
    await this.db.update(documents).set({ updatedAt: new Date() }).where(eq(documents.id, docId));
  }

  /** Replaces the history up to `uptoSeq` with one snapshot `state` (which may already hold later updates). */
  async compact(docId: string, uptoSeq: number, state: Uint8Array): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.insert(docSnapshots).values({ docId, uptoSeq, state }).onConflictDoUpdate({ target: [docSnapshots.docId, docSnapshots.uptoSeq], set: { state } });
      await tx.delete(docUpdates).where(and(eq(docUpdates.docId, docId), lte(docUpdates.seq, uptoSeq)));
      await tx.delete(docSnapshots).where(and(eq(docSnapshots.docId, docId), lt(docSnapshots.uptoSeq, uptoSeq)));
    });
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

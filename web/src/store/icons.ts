import { create } from 'zustand';
import {
  ICON_LIB_IDS,
  findIconRow,
  iconName,
  memoryIconCatalog,
  parseIconName,
  prepareIndex,
  type IconBody,
  type IconCatalog,
  type IconLibId,
  type IconLibMeta,
  type IconManifest,
  type PreparedIndex,
} from '../../../src/model/index.ts';
import { httpIconSource, type WebIconSource } from '../icons/source';

export type IconLoadStatus = 'idle' | 'loading' | 'ready' | 'error';
export type ManifestStatus = 'idle' | 'loading' | 'ready' | 'error';

interface IconsState {
  manifest: IconManifest | undefined;
  manifestStatus: ManifestStatus;
  prepared: Partial<Record<IconLibId, PreparedIndex>>;
  bodies: Record<string, IconBody>;
  status: Record<IconLibId, IconLoadStatus>;
  loadManifest: () => Promise<IconManifest | undefined>;
  loadIndex: (lib: IconLibId) => Promise<void>;
  loadAllIndexes: () => Promise<void>;
  loadBodies: (names: readonly string[]) => Promise<void>;
  catalog: () => IconCatalog;
  setIconSource: (source: WebIconSource) => void;
}

const idleStatus = (): Record<IconLibId, IconLoadStatus> =>
  Object.fromEntries(ICON_LIB_IDS.map((id) => [id, 'idle'])) as Record<IconLibId, IconLoadStatus>;

let iconSource: WebIconSource = httpIconSource;
let generation = 0;
let manifestPromise: Promise<IconManifest | undefined> | undefined;
const indexPromises = new Map<IconLibId, Promise<void>>();
const shardPromises = new Map<string, Promise<void>>();
const loadedShards = new Set<string>();

export const useIcons = create<IconsState>()((set, get) => {
  const fetchShard = (gen: number, meta: IconLibMeta, shard: number): Promise<void> => {
    const key = `${meta.id}:${shard}`;
    if (loadedShards.has(key)) return Promise.resolve();
    const pending = shardPromises.get(key);
    if (pending) return pending;
    let task!: Promise<void>;
    task = (async () => {
      try {
        const file = await iconSource.shard(meta, shard);
        if (gen !== generation) return;
        const added: Record<string, IconBody> = {};
        for (const [key, body] of Object.entries(file.icons)) added[iconName({ lib: meta.id, key })] = body;
        loadedShards.add(key);
        if (Object.keys(added).length > 0) set((s) => ({ bodies: { ...s.bodies, ...added } }));
      } catch {
        // A failed shard stays unloaded so a later request can try it again.
      } finally {
        if (shardPromises.get(key) === task) shardPromises.delete(key);
      }
    })();
    shardPromises.set(key, task);
    return task;
  };

  return {
    manifest: undefined,
    manifestStatus: 'idle',
    prepared: {},
    bodies: {},
    status: idleStatus(),

    loadManifest: () => {
      const current = get();
      if (current.manifest) return Promise.resolve(current.manifest);
      if (manifestPromise) return manifestPromise;
      const gen = generation;
      set({ manifestStatus: 'loading' });
      let task!: Promise<IconManifest | undefined>;
      task = (async () => {
        try {
          const manifest = await iconSource.manifest();
          if (gen !== generation) return undefined;
          set({ manifest, manifestStatus: 'ready' });
          return manifest;
        } catch {
          if (gen === generation) set({ manifestStatus: 'error' });
          return undefined;
        } finally {
          if (manifestPromise === task) manifestPromise = undefined;
        }
      })();
      manifestPromise = task;
      return task;
    },

    loadIndex: (lib) => {
      const current = get();
      if (current.prepared[lib] || current.status[lib] === 'loading' || current.status[lib] === 'ready') return Promise.resolve();
      const pending = indexPromises.get(lib);
      if (pending) return pending;
      const gen = generation;
      let task!: Promise<void>;
      task = (async () => {
        let meta = get().manifest?.libs.find((item) => item.id === lib);
        if (!meta) {
          const manifest = await get().loadManifest();
          if (gen !== generation) return;
          meta = (manifest ?? get().manifest)?.libs.find((item) => item.id === lib);
        }
        if (!meta || meta.status !== 'ready') return;
        if (get().prepared[lib]) return;
        set((s) => ({ status: { ...s.status, [lib]: 'loading' } }));
        try {
          const file = await iconSource.index(meta);
          if (gen !== generation) return;
          const prepared = prepareIndex(meta, file);
          set((s) => ({ prepared: { ...s.prepared, [lib]: prepared }, status: { ...s.status, [lib]: 'ready' } }));
        } catch {
          if (gen === generation) set((s) => ({ status: { ...s.status, [lib]: 'error' } }));
        }
      })().finally(() => {
        if (indexPromises.get(lib) === task) indexPromises.delete(lib);
      });
      indexPromises.set(lib, task);
      return task;
    },

    loadAllIndexes: async () => {
      const manifest = get().manifest ?? (await get().loadManifest());
      if (!manifest) return;
      const ready = manifest.libs.filter((meta) => meta.status === 'ready');
      await Promise.all(ready.map((meta) => get().loadIndex(meta.id)));
    },

    loadBodies: async (names) => {
      const state = get();
      const gen = generation;
      const tasks = new Map<string, Promise<void>>();
      for (const name of names) {
        if (state.bodies[name]) continue;
        const ref = parseIconName(name);
        if (!ref) continue;
        const prepared = state.prepared[ref.lib];
        if (!prepared || prepared.meta.status !== 'ready') continue;
        const row = findIconRow(prepared, ref.key);
        if (!row) continue;
        const shard = row[3];
        const key = `${ref.lib}:${shard}`;
        if (loadedShards.has(key) || tasks.has(key)) continue;
        tasks.set(key, shardPromises.get(key) ?? fetchShard(gen, prepared.meta, shard));
      }
      await Promise.all(tasks.values());
    },

    catalog: () =>
      memoryIconCatalog(
        () => get().manifest?.libs ?? [],
        () => Object.values(get().prepared).filter((entry): entry is PreparedIndex => entry !== undefined),
      ),

    setIconSource: (source) => {
      iconSource = source;
      generation += 1;
      manifestPromise = undefined;
      indexPromises.clear();
      shardPromises.clear();
      loadedShards.clear();
      set({
        manifest: undefined,
        manifestStatus: 'idle',
        prepared: {},
        bodies: {},
        status: idleStatus(),
      });
    },
  };
});

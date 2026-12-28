import type { IconBodiesFile, IconIndexFile, IconLibMeta, IconManifest } from '../../../src/model/index.ts';
import { api } from '../api/client';

export interface WebIconSource {
  manifest(): Promise<IconManifest>;
  index(meta: IconLibMeta): Promise<IconIndexFile>;
  shard(meta: IconLibMeta, n: number): Promise<IconBodiesFile>;
}

export const httpIconSource: WebIconSource = {
  manifest: () => api.iconLibs(),
  index: (meta) => api.iconIndex(meta),
  shard: (meta, n) => api.iconShard(meta, n),
};

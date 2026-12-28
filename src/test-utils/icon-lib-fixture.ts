import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IconBodiesFile, IconIndexFile, IconLibMeta } from 'oak-format/engine/model/icons/types.js';

const LICENCE = {
  holder: 'Amazon Web Services, Inc.',
  terms: 'AWS Architecture Icons: may be used to create architecture diagrams',
  url: 'https://aws.amazon.com/architecture/icons/',
  source: 'fixture',
  sourceLicence: 'fixture',
  trademark: 'AWS is a trademark of Amazon.com, Inc.',
};

const AWS4: IconLibMeta = {
  id: 'aws4',
  label: 'AWS',
  status: 'ready',
  count: 2,
  shards: 1,
  categories: ['Compute', 'Database'],
  version: 'fixture-v1',
  skipped: 0,
  licence: LICENCE,
};

const AWS4_INDEX: IconIndexFile = {
  lib: 'aws4',
  version: 'fixture-v1',
  rows: [
    ['lambda', 'Lambda', 0, 0, 'serverless compute'],
    ['rds', 'RDS', 1, 0, 'database relational'],
  ],
};

const AWS4_BODIES: IconBodiesFile = {
  lib: 'aws4',
  shard: 0,
  icons: {
    lambda: { vb: '0 0 24 24', body: '<path id="ix-aws4--lambda-p" d="M0 0h24v24H0z" fill="#ff9900"/>' },
    rds: { vb: '0 0 24 24', body: '<rect id="ix-aws4--rds-r" x="0" y="0" width="24" height="24" fill="#3b48cc"/>' },
  },
};

const ATLASSIAN: IconLibMeta = {
  id: 'atlassian',
  label: 'Atlassian',
  status: 'blocked',
  reason:
    'Atlassian solo permite usar sus íconos y logos en productos de Atlassian. Usa los logos de marca de Simple Icons.',
  substitutes: ['si:jira', 'si:confluence'],
  count: 0,
  shards: 0,
  categories: [],
  version: 'blocked-v1',
  skipped: 0,
  licence: {
    holder: 'Atlassian Pty Ltd',
    terms: 'Atlassian licenses its icon and logo assets only for Atlassian products',
    url: 'https://atlassian.design/license',
    source: 'fixture',
    sourceLicence: 'fixture',
    trademark: 'Atlassian is a trademark of Atlassian.',
  },
};

/** Writes a tiny valid `assets/icons` directory (AWS ready + Atlassian blocked) for adapter tests. */
export function writeIconLibFixture(dir: string): void {
  const write = (rel: string, data: unknown, indent?: number): void => {
    const path = join(dir, rel);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, `${JSON.stringify(data, null, indent)}\n`, 'utf8');
  };
  write('aws4/meta.json', AWS4, 2);
  write('aws4/index.json', AWS4_INDEX);
  write('aws4/bodies-0.json', AWS4_BODIES);
  write('atlassian/meta.json', ATLASSIAN, 2);
}

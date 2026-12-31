import type { ReadPack } from 'oak-format/engine/model/four/pack-file.js';
import type { Parts } from 'oak-format/engine/model/four/parts.js';
import type { Template } from 'oak-format/engine/model/four/types.js';

/* The elements for software architecture that come with the editor: a package that a file takes when it uses one of them. */

export const ARCHITECTURE_PACK = 'oak/architecture';
/** How a box asks for one of them, whatever else the file has with the same name. */
export const architectureRef = (name: ArchitectureElement): string => `architecture.${name}`;

interface Tone {
  fill: string;
  ink: string;
  soft: string;
  line: string;
  tile: string;
}
const GREEN: Tone = { fill: '#e1ebe5', ink: '#2f5d50', soft: '#4b695f', line: '#bfd2c7', tile: '#ffffff' };
const HONEY: Tone = { fill: '#f8ead6', ink: '#7d541a', soft: '#7d6038', line: '#ecd2ab', tile: '#ffffff' };
const BLUE: Tone = { fill: '#e6edf2', ink: '#335469', soft: '#4e6a7d', line: '#c4d4df', tile: '#ffffff' };
const WHITE: Tone = { fill: '#ffffff', ink: '#3f524a', soft: '#64756d', line: '#d3dcd6', tile: '#eef3f0' };

type Side = 'left' | 'right' | 'top' | 'bottom';
interface Element {
  icon: string;
  tone: Tone;
  ports: Readonly<Record<string, Side>>;
  /** What the version and the line under it say while nobody fills them. */
  samples: { version: string; owner: string };
}

const ELEMENTS = {
  service: { icon: 'server', tone: GREEN, ports: { http: 'left', out: 'right', events: 'bottom' }, samples: { version: 'v2.1', owner: 'Team Billing' } },
  api: { icon: 'gateway', tone: GREEN, ports: { in: 'left', out: 'right' }, samples: { version: 'v3', owner: 'Team Platform' } },
  database: { icon: 'db', tone: BLUE, ports: { sql: 'left', replica: 'right' }, samples: { version: '16', owner: '2 replicas' } },
  queue: { icon: 'queue', tone: HONEY, ports: { in: 'left', out: 'right' }, samples: { version: '3 topics', owner: '3 readers' } },
  cache: { icon: 'cache', tone: BLUE, ports: { in: 'left', source: 'right' }, samples: { version: '7', owner: 'TTL 5 min' } },
  function: { icon: 'function', tone: HONEY, ports: { trigger: 'left', out: 'right' }, samples: { version: 'v1', owner: 'On demand' } },
  'web-app': { icon: 'browser', tone: WHITE, ports: { user: 'left', api: 'right' }, samples: { version: 'v5', owner: 'Public' } },
  'mobile-app': { icon: 'mobile', tone: WHITE, ports: { user: 'left', api: 'right' }, samples: { version: 'v4', owner: 'iOS · Android' } },
  external: { icon: 'cloud', tone: WHITE, ports: { in: 'left', out: 'right' }, samples: { version: 'v1', owner: 'Outside the company' } },
  storage: { icon: 'bucket', tone: BLUE, ports: { in: 'left', out: 'right' }, samples: { version: '1.2 TB', owner: '3 buckets' } },
} as const satisfies Readonly<Record<string, Element>>;

export type ArchitectureElement = keyof typeof ELEMENTS;
const isElement = (name: string): name is ArchitectureElement => Object.hasOwn(ELEMENTS, name);
export const ARCHITECTURE_ELEMENTS: readonly ArchitectureElement[] = Object.keys(ELEMENTS).filter(isElement);

const templateOf = (name: ArchitectureElement): Template => {
  const { icon, tone, ports, samples }: Element = ELEMENTS[name];
  const parts: Parts = {
    icon: { kind: 'icon', at: 'top-left', x: 12, y: 11, size: 18, icon, color: tone.ink, fill: tone.tile, radius: 9 },
    title: { kind: 'text', at: 'top-left', x: 52, y: 12, size: 14, color: tone.ink },
    sub: { kind: 'text', at: 'top-left', x: 52, y: 31, size: 11, color: tone.soft },
    version: { kind: 'text', at: 'top-right', x: 12, y: 14, size: 10, color: tone.soft, sample: samples.version },
    divider: { kind: 'line', at: 'bottom', x: 12, y: 32, color: tone.line },
    owner: { kind: 'text', at: 'bottom-left', x: 13, y: 8, size: 11, color: tone.soft, sample: samples.owner },
    health: { kind: 'status', at: 'bottom-right', x: 13, y: 12 },
    ...Object.fromEntries(Object.entries(ports).map(([port, side]) => [port, { kind: 'port', side, color: tone.ink } as const])),
  };
  return { w: 210, h: 92, fill: tone.fill, stroke: tone.line, radius: 14, parts };
};

let made: ReadPack | undefined;
/** The package as data: the panel has it in its first load, without the reader of the `.oak` text. */
export const architecturePack = (): ReadPack =>
  (made ??= {
    name: ARCHITECTURE_PACK,
    copy: { version: 1, order: 1, title: 'Software architecture', author: 'Oak', license: 'MIT', templates: Object.fromEntries(ARCHITECTURE_ELEMENTS.map((name) => [name, templateOf(name)])) },
  });

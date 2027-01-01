import type { discoverEs } from '../es/discover.js';

export const discoverEn: typeof discoverEs = {
  drift: {
    clean: 'No differences: the diagram matches the code.',
    title: (total) => `Differences between the diagram and the code (${total}):`,
    missing: (source, title) => `+ missing in the diagram: ${source} (${title})`,
    gone: (source, title, id) => `- no longer in the code: ${source} (${title}, node "${id}")`,
    changed: (source, diagram, code) => `~ different technology in ${source}: diagram ${diagram}, code ${code}`,
    newLink: (from, to, label) => `+ new connection: ${from} → ${to} (${label})`,
    goneLink: (from, to) => `- connection without support in the code: ${from} → ${to}`,
    noTech: 'no technology',
  },
  links: { imports: 'imports', uses: 'uses', calls: 'calls', 'depends on': 'depends on' },
  kinds: {
    app: ['app', 'apps'],
    library: ['library', 'libraries'],
    module: ['module', 'modules'],
    store: ['data store', 'data stores'],
    queue: ['queue or bus', 'queues or buses'],
    external: ['external service', 'external services'],
  },
  parts: ['part', 'parts'],
  connections: ['connection', 'connections'],
  filesRead: ['file read', 'files read'],
  loose: ['part without connections', 'parts without connections'],
  hidden: (parts) => `Hidden so that the diagram is easier to read: ${parts}.`,
  cut: 'Warning: the limit of files was reached; the map may be incomplete (use maxFiles to read more).',
};

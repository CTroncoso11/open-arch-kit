import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeIconLibFixture } from '../test-utils/icon-lib-fixture.js';
import { useIconLibsDir } from 'oak-format/engine/icon-libs.js';
import { isIconName } from 'oak-format/engine/icons.js';
import { findIconsFor, iconMatchesData } from './find-icons.js';

describe('findIconsFor', () => {
  it.each([
    ['database', 'db', 'gcp.cloudsql'],
    ['base de datos', 'db', 'gcp.cloudsql'],
    ['cola de mensajes', 'queue', 'gcp.pubsub'],
    ['pago', 'payment', undefined],
    ['usuario', 'user', undefined],
    ['Caché', 'cache', undefined],
    ['autenticación', 'shield', undefined],
  ])('maps "%s" to the icon %s', (concept, icon, tech) => {
    const found = findIconsFor(concept);
    expect(found.icons).toContain(icon);
    if (tech) expect(found.tech.map((t) => t.key)).toContain(tech);
  });

  it('only returns icon names the renderer knows', () => {
    for (const concept of ['pago', 'cola de mensajes', 'monitoreo', 'contenedor', 'ia']) {
      const found = findIconsFor(concept);
      for (const name of [...found.icons, ...found.brands.map((b) => b.slug), ...found.tech.map((t) => t.icon)]) expect(isIconName(name), name).toBe(true);
    }
  });

  it('finds brand logos for products', () => {
    expect(findIconsFor('pago').brands.map((b) => b.slug)).toContain('si:stripe');
    expect(findIconsFor('redis').brands[0]).toEqual({ slug: 'si:redis', title: 'Redis' });
  });

  it('gives empty lists when nothing matches', () => {
    expect(iconMatchesData(findIconsFor('zzqqxx'))).toEqual({ concept: 'zzqqxx', matched: [], icons: [], tech: [], libraryIcons: [], logos: [] });
  });

  it('describes the matches for the agent', () => {
    const data = iconMatchesData(findIconsFor('cola de mensajes'));
    expect(data).toMatchObject({ concept: 'cola de mensajes', matched: expect.arrayContaining(['cola']) });
    expect(data.icons).toEqual(expect.arrayContaining(['queue', 'pubsub', 'stream']));
    expect(data.tech).toContainEqual(expect.objectContaining({ key: 'gcp.pubsub', title: 'Pub/Sub' }));
    expect(data.logos).toContainEqual({ slug: 'si:rabbitmq', title: 'RabbitMQ' });
  });

  it('adds library icon hits after the curated tech matches', () => {
    const dir = mkdtempSync(join(tmpdir(), 'oak-find-icons-'));
    writeIconLibFixture(dir);
    useIconLibsDir(dir);
    try {
      const found = findIconsFor('base de datos');
      expect(found.libs.map((hit) => hit.name)).toContain('aws4:rds');
      const data = iconMatchesData(found);
      expect(data.libraryIcons).toContainEqual({ name: 'aws4:rds', title: 'RDS', library: 'AWS', category: 'Database' });
      expect(Object.keys(data)).toEqual(['concept', 'matched', 'icons', 'tech', 'libraryIcons', 'logos']);
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

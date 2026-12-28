import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeIconLibFixture } from '../test-utils/icon-lib-fixture.js';
import { useIconLibsDir } from 'oak-format/engine/icon-libs.js';
import { isIconName } from 'oak-format/engine/icons.js';
import { describeIconMatches, findIconsFor } from './find-icons.js';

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

  it('says when nothing matches', () => {
    expect(describeIconMatches(findIconsFor('zzqqxx'))).toMatch(/^Nada para "zzqqxx"/);
  });

  it('describes the matches for the agent', () => {
    const text = describeIconMatches(findIconsFor('cola de mensajes'));
    expect(text).toMatch(/^"cola de mensajes" → cola/);
    expect(text).toContain('Íconos locales (icon): queue, pubsub, stream');
    expect(text).toMatch(/^- gcp\.pubsub {2}Pub\/Sub/m);
    expect(text).toMatch(/^- si:rabbitmq {2}RabbitMQ$/m);
  });

  it('adds library icon hits after the curated tech matches', () => {
    const dir = mkdtempSync(join(tmpdir(), 'oak-find-icons-'));
    writeIconLibFixture(dir);
    useIconLibsDir(dir);
    try {
      const found = findIconsFor('base de datos');
      expect(found.libs.map((hit) => hit.name)).toContain('aws4:rds');
      const text = describeIconMatches(found);
      expect(text).toContain('Íconos de bibliotecas (icon):');
      expect(text).toContain('- aws4:rds · RDS · AWS / Database');
      expect(text.indexOf('Tecnologías (tech')).toBeLessThan(text.indexOf('Íconos de bibliotecas (icon)'));
      expect(text.indexOf('Íconos de bibliotecas (icon)')).toBeLessThan(text.indexOf('Logos (icon)'));
    } finally {
      useIconLibsDir();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

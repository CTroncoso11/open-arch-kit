import type { LinkLabel, PartKind } from '../../discover/model.js';

export const discoverEs = {
  drift: {
    clean: 'Sin diferencias: el diagrama coincide con el código.',
    title: (total: number) => `Diferencias entre el diagrama y el código (${total}):`,
    missing: (source: string, title: string) => `+ falta en el diagrama: ${source} (${title})`,
    gone: (source: string, title: string, id: string) => `- ya no está en el código: ${source} (${title}, nodo "${id}")`,
    changed: (source: string, diagram: string, code: string) => `~ tecnología distinta en ${source}: diagrama ${diagram}, código ${code}`,
    newLink: (from: string, to: string, label: string) => `+ conexión nueva: ${from} → ${to} (${label})`,
    goneLink: (from: string, to: string) => `- conexión sin respaldo en el código: ${from} → ${to}`,
    noTech: 'sin tecnología',
  },
  links: { imports: 'importa', uses: 'usa', calls: 'llama a', 'depends on': 'depende de' } as Record<LinkLabel, string>,
  kinds: {
    app: ['app', 'apps'],
    library: ['librería', 'librerías'],
    module: ['módulo', 'módulos'],
    store: ['almacén de datos', 'almacenes de datos'],
    queue: ['cola o bus', 'colas o buses'],
    external: ['servicio externo', 'servicios externos'],
  } as Record<PartKind, [one: string, many: string]>,
  parts: ['pieza', 'piezas'] as [one: string, many: string],
  connections: ['conexión', 'conexiones'] as [one: string, many: string],
  filesRead: ['archivo leído', 'archivos leídos'] as [one: string, many: string],
  loose: ['pieza sin conexiones', 'piezas sin conexiones'] as [one: string, many: string],
  hidden: (parts: string) => `Se ocultan ${parts} para que el diagrama se lea mejor.`,
  cut: 'Aviso: se alcanzó el límite de archivos; el mapa puede estar incompleto (usa maxFiles para leer más).',
};

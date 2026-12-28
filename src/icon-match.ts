import type { LocalIcon } from 'oak-format/engine/local-icons.js';
import { ICON_LIB_LABEL, type IconHit } from 'oak-format/engine/model/icons/index.js';
import { TECH, type Tech } from 'oak-format/engine/tech.js';
import { BRAND_PREFIX } from 'oak-format/engine/model/icons/names.js';
import type { BrandHit } from './model/icons/brands.js';

/** The catalogues that Node reads from the disk and the browser from the server. */
export interface IconShelf {
  brands: (query: string, limit: number) => readonly BrandHit[];
  /** The title of a Simple Icons brand; undefined when it does not exist. */
  brandTitle: (slug: string) => string | undefined;
  libs: (query: string, limit: number) => readonly IconHit[];
}

interface Concept {
  /** Spanish and English words and phrases that name the concept. */
  words: readonly string[];
  icons: readonly LocalIcon[];
  /** Simple Icons slugs of the usual products. */
  brands?: readonly string[];
}

const CONCEPTS: readonly Concept[] = [
  { words: ['base de datos', 'database', 'bd', 'db', 'sql', 'tabla', 'table', 'persistencia', 'persistence', 'datos'], icons: ['db', 'warehouse'], brands: ['postgresql', 'mysql', 'mongodb'] },
  { words: ['cola', 'cola de mensajes', 'queue', 'message queue', 'mensajeria', 'messaging', 'broker', 'evento', 'eventos', 'event', 'events', 'pubsub', 'topico', 'topic', 'async'], icons: ['queue', 'pubsub', 'stream'], brands: ['rabbitmq', 'apachekafka'] },
  { words: ['pago', 'pagos', 'payment', 'payments', 'cobro', 'tarjeta', 'card', 'checkout', 'billing', 'facturacion', 'factura', 'invoice'], icons: ['payment'], brands: ['stripe', 'paypal', 'mercadopago'] },
  { words: ['usuario', 'usuarios', 'user', 'users', 'persona', 'person', 'cliente', 'customer', 'actor', 'people', 'gente'], icons: ['user'] },
  { words: ['servidor', 'server', 'backend', 'servicio', 'service', 'microservicio', 'microservice', 'aplicacion', 'application'], icons: ['server', 'container'], brands: ['nestjs', 'nodedotjs'] },
  { words: ['api', 'endpoint', 'rest', 'graphql', 'gateway', 'api gateway', 'pasarela', 'integracion', 'integration'], icons: ['api', 'gateway'], brands: ['graphql', 'kong'] },
  { words: ['cache', 'memoria', 'memory', 'redis', 'en memoria', 'in memory'], icons: ['cache'], brands: ['redis', 'memcached'] },
  { words: ['almacenamiento', 'storage', 'archivo', 'archivos', 'file', 'files', 'bucket', 'objeto', 'objetos', 'object storage', 'blob', 'documento', 'document'], icons: ['bucket', 'file'], brands: ['minio'] },
  { words: ['seguridad', 'security', 'auth', 'autenticacion', 'authentication', 'autorizacion', 'authorization', 'login', 'acceso', 'access', 'permiso', 'permission', 'oauth', 'identidad', 'identity', 'sso'], icons: ['shield', 'lock', 'key'], brands: ['auth0', 'okta', 'keycloak'] },
  { words: ['web', 'navegador', 'browser', 'frontend', 'sitio', 'site', 'pagina web', 'web page', 'spa', 'portal'], icons: ['browser'], brands: ['react', 'angular'] },
  { words: ['movil', 'mobile', 'celular', 'phone', 'telefono', 'app movil', 'mobile app', 'ios', 'android'], icons: ['mobile'], brands: ['android', 'apple', 'flutter'] },
  { words: ['correo', 'email', 'mail', 'e-mail', 'notificacion', 'notification', 'notificaciones', 'notifications', 'alerta', 'alert', 'aviso', 'sms', 'push'], icons: ['mail', 'bell', 'alert'], brands: ['twilio', 'sendgrid'] },
  { words: ['busqueda', 'search', 'buscar', 'buscador', 'indice', 'index', 'search engine'], icons: ['search'], brands: ['elasticsearch', 'algolia'] },
  { words: ['ia', 'ai', 'inteligencia artificial', 'artificial intelligence', 'ml', 'machine learning', 'aprendizaje automatico', 'modelo', 'model', 'llm', 'chatbot', 'agente', 'agent'], icons: ['ai'], brands: ['openai', 'anthropic', 'huggingface'] },
  { words: ['analitica', 'analytics', 'metricas', 'metrics', 'reporte', 'reportes', 'report', 'reports', 'bi', 'kpi'], icons: ['analytics', 'dashboard'], brands: ['looker', 'powerbi'] },
  { words: ['dashboard', 'tablero', 'panel', 'consola', 'console'], icons: ['dashboard', 'monitor'] },
  { words: ['monitoreo', 'monitoring', 'observabilidad', 'observability', 'logs', 'logging', 'trazas', 'tracing', 'apm'], icons: ['monitor', 'analytics'], brands: ['grafana', 'prometheus', 'datadog'] },
  { words: ['contenedor', 'container', 'docker', 'kubernetes', 'k8s', 'pod', 'cluster', 'orquestador', 'orchestrator'], icons: ['container', 'cluster'], brands: ['docker', 'kubernetes'] },
  { words: ['funcion', 'function', 'serverless', 'lambda', 'faas'], icons: ['function'] },
  { words: ['red', 'network', 'vpc', 'subred', 'subnet', 'dns', 'vpn'], icons: ['network'] },
  { words: ['balanceador', 'load balancer', 'balanceo', 'lb', 'proxy', 'ingress'], icons: ['lb'], brands: ['nginx'] },
  { words: ['cdn', 'borde', 'edge', 'contenido estatico', 'static content'], icons: ['cdn'], brands: ['cloudflare'] },
  { words: ['firewall', 'cortafuegos', 'waf'], icons: ['firewall', 'shield'] },
  { words: ['programador', 'scheduler', 'cron', 'tarea programada', 'scheduled job', 'job', 'batch', 'lote', 'nocturno', 'nightly'], icons: ['scheduler', 'clock'], brands: ['apacheairflow'] },
  { words: ['streaming', 'stream', 'flujo de datos', 'data stream', 'tiempo real', 'real time', 'realtime', 'cdc'], icons: ['stream'], brands: ['apachekafka'] },
  { words: ['data warehouse', 'warehouse', 'almacen de datos', 'datalake', 'data lake', 'lago de datos', 'olap'], icons: ['warehouse'], brands: ['snowflake', 'databricks'] },
  { words: ['erp', 'sap', 'backoffice', 'back office', 'sistema legado', 'legacy'], icons: ['erp'], brands: ['sap'] },
  { words: ['configuracion', 'config', 'settings', 'ajustes', 'parametros', 'parameters'], icons: ['gear'] },
  { words: ['git', 'repositorio', 'repository', 'repo', 'codigo', 'code', 'versionado', 'version control', 'ci', 'cd', 'pipeline'], icons: ['git'], brands: ['github', 'gitlab', 'githubactions'] },
  { words: ['certificado', 'certificate', 'tls', 'ssl', 'https'], icons: ['cert', 'lock'] },
  { words: ['registro', 'registry', 'artefactos', 'artifacts', 'imagenes', 'images'], icons: ['registry'] },
  { words: ['maquina virtual', 'virtual machine', 'vm', 'instancia', 'instance', 'host'], icons: ['vm', 'server'] },
  { words: ['iot', 'dispositivo', 'device', 'sensor', 'chip', 'hardware', 'embebido', 'embedded'], icons: ['chip'] },
  { words: ['sincronizacion', 'sync', 'replicacion', 'replication', 'integracion de datos', 'etl'], icons: ['sync'] },
  { words: ['historial', 'history', 'auditoria', 'audit', 'versiones', 'versions', 'bitacora', 'log de cambios', 'changelog'], icons: ['history'] },
  { words: ['nube', 'cloud', 'saas', 'externo', 'external', 'tercero', 'third party'], icons: ['cloud'] },
  { words: ['tienda', 'store', 'retail', 'comercio', 'ecommerce', 'e-commerce', 'shop', 'carrito', 'cart', 'catalogo', 'catalog', 'producto', 'product'], icons: ['store'], brands: ['shopify'] },
  { words: ['filtro', 'filter', 'regla', 'rule', 'reglas', 'rules', 'validacion', 'validation'], icons: ['filter', 'check'] },
  { words: ['escalado', 'scale', 'scaling', 'autoscaling', 'autoescalado', 'escala'], icons: ['scale'] },
  { words: ['borrar', 'delete', 'eliminar', 'papelera', 'trash', 'purga', 'purge'], icons: ['trash'] },
  { words: ['capas', 'layers', 'stack', 'plataforma', 'platform'], icons: ['layers'] },
  { words: ['aprobacion', 'approval', 'aprobado', 'approved', 'ok', 'check', 'exito', 'success'], icons: ['check'] },
  { words: ['tiempo', 'time', 'reloj', 'clock', 'espera', 'timeout', 'plazo', 'deadline'], icons: ['clock'] },
];

const norm = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const padded = (text: string): string => ` ${text} `;

/** 3: the whole query is the word · 2: the query contains the word as whole words · 1: the word starts with the query. */
function score(query: string, word: string): number {
  if (query === word) return 3;
  if (padded(query).includes(padded(word))) return 2;
  return query.length >= 3 && word.startsWith(query) ? 1 : 0;
}

export interface IconMatches {
  query: string;
  /** Words of the concepts that matched, best first. */
  concepts: string[];
  icons: string[];
  tech: Tech[];
  libs: IconHit[];
  brands: BrandHit[];
}

const TECH_LIMIT = 12;
const BRAND_LIMIT = 12;
const LIB_LIMIT = 12;

export function iconHitRow(hit: IconHit): string {
  const label = ICON_LIB_LABEL[hit.lib];
  return `${hit.name} · ${hit.title} · ${hit.category.length > 0 ? `${label} / ${hit.category}` : label}`;
}

const uniqueBy = <T>(items: readonly T[], key: (item: T) => string): T[] => [...new Map(items.map((i) => [key(i), i])).values()];

/** Icons, tech keys and brand logos for a concept in Spanish or English ("cola de mensajes", "pago", "database"). */
export function matchIcons(concept: string, shelf: IconShelf): IconMatches {
  const query = norm(concept);
  const matched = CONCEPTS.map((c) => ({ c, s: Math.max(0, ...c.words.map((w) => score(query, norm(w)))) }))
    .filter((m) => m.s > 0)
    .sort((a, b) => b.s - a.s);
  const terms = [query, ...matched.flatMap((m) => m.c.words.map(norm))].filter((t) => t.length >= 2);
  const techText = (t: Tech): string => padded(norm(`${t.key} ${t.title} ${t.stereotype}`));
  const tech = [...TECH.values()]
    .map((t) => ({ t, rank: terms.findIndex((term) => techText(t).includes(padded(term))) }))
    .filter((x) => x.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.t)
    .slice(0, TECH_LIMIT);
  const known = matched.flatMap((m) => (m.c.brands ?? []).flatMap((slug) => {
    const title = shelf.brandTitle(slug);
    return title === undefined ? [] : [{ slug: `${BRAND_PREFIX}${slug}`, title }];
  }));
  const brands = uniqueBy([...known, ...(query.length >= 2 ? shelf.brands(concept.trim(), BRAND_LIMIT) : [])], (b) => b.slug).slice(0, BRAND_LIMIT);
  const libs = concept.trim().length >= 2 ? [...shelf.libs(concept.trim(), LIB_LIMIT)] : [];
  return {
    query: concept,
    concepts: matched.map((m) => m.c.words[0] ?? ''),
    icons: [...new Set(matched.flatMap((m) => m.c.icons))],
    tech,
    libs,
    brands,
  };
}

/** `elsewhere`: what else to try when nothing fits. */
export function iconMatchesText(m: IconMatches, elsewhere = ''): string {
  const empty = m.icons.length === 0 && m.tech.length === 0 && m.libs.length === 0 && m.brands.length === 0;
  if (empty) return `Nada para "${m.query}". Prueba con otra palabra (español o inglés)${elsewhere}.`;
  const lines = [`"${m.query}"${m.concepts.length > 0 ? ` → ${m.concepts.join(', ')}` : ''}`];
  lines.push(`Íconos locales (icon): ${m.icons.join(', ') || '(ninguno)'}`);
  lines.push(`Tecnologías (tech, ponen título, estereotipo e ícono):${m.tech.length > 0 ? '' : ' (ninguna)'}`, ...m.tech.map((t) => `- ${t.key}  ${t.title} · ${t.stereotype} · ${t.icon}`));
  lines.push(`Íconos de bibliotecas (icon):${m.libs.length > 0 ? '' : ' (ninguno)'}`, ...m.libs.map((l) => `- ${iconHitRow(l)}`));
  lines.push(`Logos (icon):${m.brands.length > 0 ? '' : ' (ninguno)'}`, ...m.brands.map((b) => `- ${b.slug}  ${b.title}`));
  lines.push('', 'Uso: en un nodo "icon": "<ícono>" o "tech": "<clave>" (tech ya trae ícono).');
  return lines.join('\n');
}

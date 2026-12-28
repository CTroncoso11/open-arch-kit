import { TECH } from 'oak-format/engine/tech.js';
import type { Lang } from './imports.js';
import type { PartKind, TechKey } from './model.js';
import {
  DOTNET_SERVICES,
  GO_SERVICES,
  JAVA_ARTIFACTS,
  JAVA_NEEDLES,
  JS_SERVICES,
  PHP_SERVICES,
  PY_SERVICES,
  RUBY_SERVICES,
  RUST_SERVICES,
} from './service-tables.js';

const IMAGES: [pattern: RegExp, tech: TechKey][] = [
  [/postgres|postgis|timescale/, 'postgres'],
  [/mariadb/, 'mariadb'],
  [/mysql/, 'mysql'],
  [/mongo/, 'mongodb'],
  [/redis|valkey/, 'redis'],
  [/memcached/, 'memcached'],
  [/kafka|redpanda/, 'kafka'],
  [/rabbitmq/, 'rabbitmq'],
  [/^nats/, 'nats'],
  [/elasticsearch|opensearch/, 'elasticsearch'],
  [/mosquitto|emqx/, 'mqtt'],
  [/clickhouse/, 'clickhouse'],
  [/neo4j/, 'neo4j'],
  [/cassandra/, 'cassandra'],
  [/minio/, 'minio'],
  [/mssql/, 'sqlserver'],
];

const known = (tech: TechKey | undefined): TechKey | undefined => (tech !== undefined && TECH.has(tech) ? tech : undefined);

/** Longest key of `table` equal to `name` or a prefix of it followed by `sep`. */
function byPrefix(table: Record<string, TechKey>, name: string, sep: string): TechKey | undefined {
  const keys = Object.keys(table).filter((k) => name === k || name.startsWith(`${k}${sep}`));
  const best = keys.sort((a, b) => b.length - a.length)[0];
  return best === undefined ? undefined : table[best];
}

function javaService(name: string): TechKey | undefined {
  const artifact = name.split(':').pop() ?? name;
  const lower = name.toLowerCase();
  return JAVA_ARTIFACTS[artifact] ?? JAVA_NEEDLES.find(([needle]) => lower.includes(needle))?.[1];
}

/** The data or messaging service behind a dependency or import name (npm, PyPI, Go module, Maven, NuGet or .NET namespace, gem, composer, crate). */
export function serviceTech(lang: Lang, name: string): TechKey | undefined {
  switch (lang) {
    case 'js':
      return known(JS_SERVICES[name]);
    case 'python':
      return known(PY_SERVICES[name.toLowerCase().replace(/_/g, '-')]);
    case 'go':
      return known(byPrefix(GO_SERVICES, name, '/'));
    case 'java':
      return known(javaService(name));
    case 'dotnet':
      return known(byPrefix(DOTNET_SERVICES, name, '.'));
    case 'ruby':
      return known(RUBY_SERVICES[name]);
    case 'php':
      return known(PHP_SERVICES[name.toLowerCase()]);
    case 'rust':
      return known(RUST_SERVICES[name.replace(/_/g, '-')]);
  }
}

/** The service behind a container image such as `postgres:16` or `bitnami/kafka`. */
export function imageTech(image: string): TechKey | undefined {
  const repo = image.split('@')[0]?.split(':')[0]?.split('/').pop()?.toLowerCase() ?? '';
  return known(IMAGES.find(([re]) => re.test(repo))?.[1]);
}

const QUEUE_HINT = /mensajer|cola|stream|notificaci|bus de eventos|IoT/i;
const STORE_HINT = /base de datos|NoSQL|documentos|objetos|cache|warehouse|búsqueda|analítica|grafos|series de tiempo|SQL/i;

export function serviceKind(tech: TechKey): PartKind {
  const entry = TECH.get(tech);
  if (!entry) return 'external';
  if (entry.category === 'Mensajería' || QUEUE_HINT.test(entry.stereotype)) return 'queue';
  if (entry.category === 'Bases de datos' || STORE_HINT.test(entry.stereotype)) return 'store';
  return 'external';
}

interface FrameworkRule {
  dep: string;
  tech?: TechKey;
  /** The framework only makes sense in a running process (server or app shell). */
  runs: boolean;
  /** Matches any dependency that contains `dep`. */
  partial?: boolean;
}

/** Ordered: the first match wins, so a framework beats the libraries it brings along. */
const FRAMEWORKS: Record<Lang, FrameworkRule[]> = {
  js: [
    { dep: '@nestjs/core', tech: 'nestjs', runs: true },
    { dep: 'next', tech: 'nextjs', runs: true },
    { dep: 'nuxt', tech: 'vue', runs: true },
    { dep: '@angular/core', tech: 'angular', runs: true },
    { dep: 'vue', tech: 'vue', runs: false },
    { dep: 'react', tech: 'react', runs: false },
    { dep: 'fastify', tech: 'fastify', runs: true },
    { dep: 'express', tech: 'nodejs', runs: true },
    { dep: 'koa', tech: 'nodejs', runs: true },
    { dep: '@hapi/hapi', tech: 'nodejs', runs: true },
  ],
  python: [
    { dep: 'fastapi', tech: 'fastapi', runs: true },
    { dep: 'django', tech: 'django', runs: true },
    { dep: 'flask', tech: 'python', runs: true },
  ],
  java: [
    { dep: 'spring-boot', tech: 'spring', runs: true, partial: true },
    { dep: 'org.springframework.boot', tech: 'spring', runs: true, partial: true },
  ],
  go: [],
  dotnet: [],
  ruby: [
    { dep: 'rails', runs: true },
    { dep: 'sinatra', runs: true },
  ],
  php: [
    { dep: 'laravel/framework', tech: 'php', runs: true },
    { dep: 'symfony/framework-bundle', tech: 'php', runs: true },
    { dep: 'slim/slim', tech: 'php', runs: true },
  ],
  rust: [
    { dep: 'actix-web', runs: true },
    { dep: 'axum', runs: true },
    { dep: 'rocket', runs: true },
  ],
};

export interface Framework {
  tech?: TechKey;
  runs: boolean;
  /** The dependency that revealed the framework, as declared. */
  dep: string;
}

export function frameworkOf(lang: Lang, deps: readonly string[]): Framework | undefined {
  const norm = (name: string): string => (lang === 'python' ? name.toLowerCase() : name);
  for (const rule of FRAMEWORKS[lang]) {
    const dep = deps.find((d) => (rule.partial ? norm(d).includes(rule.dep) : norm(d) === rule.dep));
    if (dep !== undefined) return { tech: known(rule.tech), runs: rule.runs, dep };
  }
  return undefined;
}

const LANGUAGE_TECH: Record<Lang, TechKey | undefined> = {
  js: 'nodejs',
  python: 'python',
  go: 'go',
  java: 'java',
  dotnet: 'dotnet',
  ruby: undefined,
  php: 'php',
  rust: undefined,
};

export function languageTech(lang: Lang, typescript: boolean): TechKey | undefined {
  return known(lang === 'js' && typescript ? 'typescript' : LANGUAGE_TECH[lang]);
}

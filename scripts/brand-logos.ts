/**
 * Builds engine/assets/brand-logos.json of oak-format: the full-colour logo of each Simple Icons brand of the catalog, drawn when
 * `iconColor` is `brand`. Simple Icons are one colour with holes, so what is white in the logo shows the tile behind.
 *
 *   tsx scripts/brand-logos.ts <iconify-logos-icons.json>
 *
 * Source: npm pack @iconify-json/logos (CC0).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OAK_FORMAT_ASSETS } from './oak-format-dir.js';
import { logoIcon, readLogos } from './svg-icons.js';

/** Simple Icons slug → name in the logos set. Brands whose logo is only a long word stay out: unreadable at 18 px. */
const LOGOS: Readonly<Record<string, string>> = {
  postgresql: 'postgresql',
  mysql: 'mysql-icon',
  mariadb: 'mariadb-icon',
  mongodb: 'mongodb-icon',
  redis: 'redis',
  apachecassandra: 'cassandra',
  elasticsearch: 'elasticsearch',
  clickhouse: 'clickhouse-icon',
  influxdb: 'influxdb-icon',
  snowflake: 'snowflake-icon',
  databricks: 'databricks-icon',
  supabase: 'supabase-icon',
  apachekafka: 'kafka-icon',
  rabbitmq: 'rabbitmq-icon',
  natsdotio: 'nats-icon',
  apachespark: 'apache-spark',
  apacheflink: 'apache-flink-icon',
  apacheairflow: 'airflow-icon',
  nestjs: 'nestjs',
  nodedotjs: 'nodejs-icon',
  fastify: 'fastify-icon',
  typescript: 'typescript-icon',
  react: 'react',
  nextdotjs: 'nextjs-icon',
  angular: 'angular-icon',
  springboot: 'spring-icon',
  dotnet: 'dotnet',
  python: 'python',
  fastapi: 'fastapi-icon',
  django: 'django-icon',
  go: 'go',
  php: 'php',
  graphql: 'graphql',
  docker: 'docker-icon',
  kubernetes: 'kubernetes',
  helm: 'helm',
  redhatopenshift: 'openshift',
  nginx: 'nginx',
  apachetomcat: 'tomcat',
  traefikproxy: 'traefik-proxy-icon',
  kong: 'kong-icon',
  cloudflare: 'cloudflare-icon',
  terraform: 'terraform-icon',
  vault: 'vault-icon',
  auth0: 'auth0-icon',
  linux: 'linux-tux',
  ubuntu: 'ubuntu',
  redhat: 'redhat-icon',
  grafana: 'grafana',
  prometheus: 'prometheus',
  datadog: 'datadog-icon',
  newrelic: 'new-relic-icon',
  sentry: 'sentry-icon',
  opentelemetry: 'opentelemetry-icon',
  github: 'github-icon',
  githubactions: 'github-actions',
  gitlab: 'gitlab-icon',
  jenkins: 'jenkins',
  argo: 'argo-icon',
};

const [logosJson] = process.argv.slice(2);
if (!logosJson) throw new Error('Uso: tsx scripts/brand-logos.ts <logos icons.json>');
const logos = readLogos(logosJson);
const out = Object.fromEntries(Object.entries(LOGOS).map(([slug, name]) => [slug, logoIcon(logos, name, `sl-${slug}`)]));
const target = join(OAK_FORMAT_ASSETS, 'brand-logos.json');
writeFileSync(target, `${JSON.stringify(out)}\n`);
console.log(`${Object.keys(out).length} logos → ${target}`);

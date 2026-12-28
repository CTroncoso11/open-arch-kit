/**
 * Builds engine/assets/vendor-icons.json of oak-format: official product icons for the cloud catalog.
 *
 *   tsx scripts/vendor-icons.ts <gcp-legacy-dir> <gcp-core-dir> <azure-dir> <iconify-logos-icons.json>
 *
 * Sources (download and unzip first):
 *   https://services.google.com/fh/files/misc/google-cloud-legacy-icons.zip
 *   https://services.google.com/fh/files/misc/core-products-icons.zip
 *   https://arch-center.azureedge.net/icons/Azure_Public_Service_Icons_V21.zip
 *   npm pack @iconify-json/logos  (CC0; AWS service icons)
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { iconBody } from 'oak-format/engine/icon-libs.js';
import type { IconLibId } from 'oak-format/engine/model/icons/index.js';
import { OAK_FORMAT_ASSETS } from './oak-format-dir.js';
import { logoIcon, normalize, readLogos, type VendorIcon } from './svg-icons.js';

type Source = { from: 'gcp' | 'core' | 'azure'; file: string } | { from: 'logos'; name: string } | { from: 'lib'; lib: IconLibId; key: string };

const gcp = (file: string): Source => ({ from: 'gcp', file: `${file}.svg` });
const azure = (file: string): Source => ({ from: 'azure', file: `${file}.svg` });
const logos = (name: string): Source => ({ from: 'logos', name });
const lib = (id: IconLibId, key: string): Source => ({ from: 'lib', lib: id, key });

const ICONS: Record<string, Source> = {
  'gcp-cloudrun': gcp('cloud_run'),
  'gcp-functions': gcp('cloud_functions'),
  'gcp-compute': gcp('compute_engine'),
  'gcp-appengine': gcp('app_engine'),
  'gcp-cloudsql': gcp('cloud_sql'),
  'gcp-alloydb': { from: 'core', file: 'AlloyDB-512-color.svg' },
  'gcp-firestore': gcp('firestore'),
  'gcp-memorystore': gcp('memorystore'),
  'gcp-tasks': gcp('cloud_tasks'),
  'gcp-scheduler': gcp('cloud_scheduler'),
  'gcp-workflows': gcp('workflows'),
  'gcp-vertexai': gcp('vertexai'),
  'gcp-apigateway': gcp('cloud_api_gateway'),
  'gcp-apigee': gcp('apigee_api_platform'),
  'gcp-lb': gcp('cloud_load_balancing'),
  'gcp-cdn': gcp('cloud_cdn'),
  'gcp-armor': gcp('cloud_armor'),
  'gcp-dns': gcp('cloud_dns'),
  'gcp-vpc': gcp('virtual_private_cloud'),
  'gcp-vpn': gcp('cloud_vpn'),
  'gcp-interconnect': gcp('cloud_interconnect'),
  'gcp-secretmanager': gcp('secret_manager'),
  'gcp-kms': gcp('key_management_service'),
  'gcp-iam': gcp('identity_and_access_management'),
  'gcp-logging': gcp('cloud_logging'),
  'gcp-monitoring': gcp('cloud_monitoring'),
  'gcp-artifactregistry': gcp('artifact_registry'),
  'gcp-cloudbuild': gcp('cloud_build'),
  'gcp-gke': gcp('google_kubernetes_engine'),
  'gcp-spanner': gcp('cloud_spanner'),
  'gcp-bigtable': gcp('bigtable'),
  'gcp-bigquery': gcp('bigquery'),
  'gcp-gcs': gcp('cloud_storage'),
  'gcp-pubsub': gcp('pubsub'),
  'gcp-dataflow': gcp('dataflow'),
  'gcp-dataproc': gcp('dataproc'),
  'gcp-composer': gcp('cloud_composer'),
  'gcp-looker': gcp('looker'),
  'aws-ec2': logos('aws-ec2'),
  'aws-lambda': logos('aws-lambda'),
  'aws-ecs': logos('aws-ecs'),
  'aws-eks': logos('aws-eks'),
  'aws-fargate': logos('aws-fargate'),
  'aws-rds': logos('aws-rds'),
  'aws-aurora': logos('aws-aurora'),
  'aws-dynamodb': logos('aws-dynamodb'),
  'aws-elasticache': logos('aws-elasticache'),
  'aws-s3': logos('aws-s3'),
  'aws-sqs': logos('aws-sqs'),
  'aws-sns': logos('aws-sns'),
  'aws-eventbridge': logos('aws-eventbridge'),
  'aws-kinesis': logos('aws-kinesis'),
  'aws-msk': logos('aws-msk'),
  'aws-stepfunctions': logos('aws-step-functions'),
  'aws-redshift': logos('aws-redshift'),
  'aws-athena': logos('aws-athena'),
  'aws-glue': logos('aws-glue'),
  'aws-opensearch': logos('aws-open-search'),
  'aws-bedrock': logos('aws-bedrock'),
  'aws-apigateway': logos('aws-api-gateway'),
  'aws-alb': logos('aws-elb'),
  'aws-cloudfront': logos('aws-cloudfront'),
  'aws-route53': logos('aws-route53'),
  'aws-waf': logos('aws-waf'),
  'aws-vpc': logos('aws-vpc'),
  'aws-cognito': logos('aws-cognito'),
  'aws-iam': logos('aws-iam'),
  'aws-secretsmanager': logos('aws-secrets-manager'),
  'aws-kms': logos('aws-kms'),
  'aws-cloudwatch': logos('aws-cloudwatch'),
  'azure-appservice': azure('10035-icon-service-App-Services'),
  'azure-functions': azure('10029-icon-service-Function-Apps'),
  'azure-vm': azure('10021-icon-service-Virtual-Machine'),
  'azure-aks': azure('10023-icon-service-Kubernetes-Services'),
  'azure-sql': azure('10130-icon-service-SQL-Database'),
  'azure-cosmosdb': azure('10121-icon-service-Azure-Cosmos-DB'),
  'azure-redis': azure('10137-icon-service-Cache-Redis'),
  'azure-blob': azure('10086-icon-service-Storage-Accounts'),
  'azure-servicebus': azure('10836-icon-service-Azure-Service-Bus'),
  'azure-eventhubs': azure('00039-icon-service-Event-Hubs'),
  'azure-apim': azure('10042-icon-service-API-Management-Services'),
  'azure-frontdoor': azure('10073-icon-service-Front-Door-and-CDN-Profiles'),
  'azure-keyvault': azure('10245-icon-service-Key-Vaults'),
  'azure-entra': lib('azure', 'azure-active-directory'),
  'azure-sqlserver': azure('10132-icon-service-SQL-Server'),
  'aws-ecr': lib('aws4', 'ecr'),
  'aws-directconnect': lib('aws4', 'direct-connect'),
  'azure-monitor': azure('00001-icon-service-Monitor'),
  memcached: logos('memcached'),
};

function indexSvgs(dir: string, out = new Map<string, string>()): Map<string, string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) indexSvgs(path, out);
    else if (name.endsWith('.svg') && !out.has(name)) out.set(basename(name), path);
  }
  return out;
}

function main(): void {
  const [gcpDir, coreDir, azureDir, logosJson] = process.argv.slice(2);
  if (!gcpDir || !coreDir || !azureDir || !logosJson) throw new Error('Uso: tsx scripts/vendor-icons.ts <gcp-legacy> <gcp-core> <azure> <logos icons.json>');
  const files = { gcp: indexSvgs(gcpDir), core: indexSvgs(coreDir), azure: indexSvgs(azureDir) };
  const logosSet = readLogos(logosJson);
  const out: Record<string, VendorIcon> = {};
  for (const [name, src] of Object.entries(ICONS)) {
    const prefix = `vi-${name}`;
    if (src.from === 'logos') {
      out[name] = logoIcon(logosSet, src.name, prefix);
      continue;
    }
    if (src.from === 'lib') {
      const icon = iconBody({ lib: src.lib, key: src.key });
      if (!icon) throw new Error(`Falta ${src.key} en ${src.lib}`);
      out[name] = normalize(`<svg viewBox="${icon.vb}">${icon.body}</svg>`, prefix);
      continue;
    }
    const path = files[src.from].get(src.file);
    if (!path) throw new Error(`Falta ${src.file} en ${src.from}`);
    out[name] = normalize(readFileSync(path, 'utf8'), prefix);
  }
  const target = join(OAK_FORMAT_ASSETS, 'vendor-icons.json');
  writeFileSync(target, `${JSON.stringify(out)}\n`);
  console.log(`${Object.keys(out).length} íconos → ${target}`);
}

main();

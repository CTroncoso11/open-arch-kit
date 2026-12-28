import { describe, expect, it } from 'vitest';
import { discoverFiles, type Discovery, type SourceFile } from './index.js';
import { parseManifest } from './manifests.js';
import { hasGrammar } from './parse/engine.js';

const repo = (files: Record<string, string | string[]>): SourceFile[] =>
  Object.entries(files).map(([path, content]) => ({ path, content: Array.isArray(content) ? content.join('\n') : content }));

const parts = (d: Discovery): string[] => d.parts.map((p) => `${p.id}:${p.kind}:${p.tech ?? '-'}`);
const links = (d: Discovery): string[] => d.links.map((l) => `${l.from}>${l.to}:${l.label}`);
const evidenceOf = (d: Discovery, from: string, to: string): string[] =>
  d.links.find((l) => l.from === from && l.to === to)?.evidence.map((e) => `${e.file}:${e.line}`) ?? [];

describe('discoverFiles: .NET solution', async () => {
  const files = repo({
    'Acme.sln': ['Microsoft Visual Studio Solution File, Format Version 12.00', 'Project("{FAE04EC0}") = "Api", "src\\Api\\Api.csproj", "{1}"'],
    'Directory.Packages.props': ['<Project>', '  <ItemGroup>', '    <PackageVersion Include="Npgsql" Version="8.0.0" />', '  </ItemGroup>', '</Project>'],
    'src/Api/Api.csproj': [
      '<Project Sdk="Microsoft.NET.Sdk.Web">',
      '  <ItemGroup>',
      '    <PackageReference Include="StackExchange.Redis" />',
      '    <ProjectReference Include="..\\Core\\Core.csproj" />',
      '  </ItemGroup>',
      '</Project>',
    ],
    'src/Api/Program.cs': ['using Acme.Core;', 'using StackExchange.Redis;', 'namespace Acme.Api;', 'public static class Program { }'],
    'src/Api/Controllers/OrdersController.cs': ['using Acme.Core.Orders;', '', 'namespace Acme.Api.Controllers', '{', '    public class OrdersController { }', '}'],
    'src/Core/Core.csproj': ['<Project Sdk="Microsoft.NET.Sdk">', '  <ItemGroup>', '    <PackageReference Include="Npgsql" />', '  </ItemGroup>', '</Project>'],
    'src/Core/Db.cs': ['using Npgsql;', 'namespace Acme.Core;', 'public class Db { }'],
    'src/Api/Services/OrderService.cs': ['using Acme.Core.Customers;', 'namespace Acme.Api.Services;', 'public class OrderService { }'],
    'src/Core/Orders/Order.cs': ['namespace Acme.Core.Orders;', 'public record Order(int Id);'],
    'src/Core/Customers/Customer.cs': ['namespace Acme.Core.Customers;', 'public record Customer(int Id);'],
    'tests/Api.Tests/Api.Tests.csproj': ['<Project Sdk="Microsoft.NET.Sdk">', '  <ItemGroup>', '    <ProjectReference Include="..\\..\\src\\Api\\Api.csproj" />', '  </ItemGroup>', '</Project>'],
    'tests/Api.Tests/ApiTests.cs': ['using Acme.Api;', 'namespace Acme.Api.Tests;'],
  });
  const d = await discoverFiles(files, { depth: 'packages' });

  it('makes one part per project: the web SDK is an app, the rest are libraries; tests are left out', () => {
    expect(d.name).toBe('Acme');
    expect(parts(d)).toEqual(['dep-postgres:store:postgres', 'dep-redis:store:redis', 'src-api:app:dotnet', 'src-core:library:dotnet']);
  });

  it('links projects by ProjectReference and by namespace usings, and services by NuGet package and using', () => {
    expect(links(d)).toEqual(['src-api>dep-redis:uses', 'src-api>src-core:imports', 'src-core>dep-postgres:uses']);
    expect(evidenceOf(d, 'src-api', 'src-core')).toEqual(['src/Api/Api.csproj:4', 'src/Api/Controllers/OrdersController.cs:1', 'src/Api/Program.cs:1', 'src/Api/Services/OrderService.cs:1']);
    expect(evidenceOf(d, 'src-api', 'dep-redis')).toEqual(['src/Api/Program.cs:2']);
    expect(d.parts.find((p) => p.id === 'src-api')?.evidence.map((e) => e.text)).toContain('<Project Sdk="Microsoft.NET.Sdk.Web">');
  });

  it('splits a project into folders with depth "modules"', async () => {
    const modules = await discoverFiles(files);
    expect(links(modules)).toEqual([
      'src-api>dep-redis:uses',
      'src-api>src-core:imports',
      'src-api-controllers>src-core-orders:imports',
      'src-api-services>src-core-customers:imports',
      'src-core>dep-postgres:uses',
    ]);
  });
});

describe('discoverFiles: Maven multi-module', async () => {
  const files = repo({
    'pom.xml': ['<project>', '  <artifactId>acme-parent</artifactId>', '  <modules><module>billing</module><module>core</module></modules>', '</project>'],
    'billing/pom.xml': [
      '<project>',
      '  <parent><artifactId>acme-parent</artifactId></parent>',
      '  <artifactId>billing</artifactId>',
      '  <dependencies>',
      '    <dependency><artifactId>spring-boot-starter-web</artifactId></dependency>',
      '    <dependency><artifactId>postgresql</artifactId></dependency>',
      '    <dependency><artifactId>core</artifactId></dependency>',
      '  </dependencies>',
      '</project>',
    ],
    'billing/src/main/java/com/acme/billing/InvoiceService.java': [
      'package com.acme.billing;',
      '',
      'import com.acme.core.Money;',
      'import com.acme.core.util.*;',
      'import java.util.List;',
      'public class InvoiceService { }',
    ],
    'billing/src/test/java/com/acme/billing/InvoiceServiceTest.java': ['package com.acme.billing;', 'import com.acme.reports.Report;'],
    'core/pom.xml': ['<project>', '  <artifactId>core</artifactId>', '</project>'],
    'core/src/main/java/com/acme/core/Money.java': ['package com.acme.core;', 'public class Money { }'],
    'core/src/main/java/com/acme/core/util/Strings.java': ['package com.acme.core.util;', 'public class Strings { }'],
    'reports/build.gradle.kts': ['dependencies {', '    implementation(project(":billing"))', '}'],
    'reports/src/main/kotlin/com/acme/reports/Report.kt': ['package com.acme.reports', '', 'import com.acme.billing.InvoiceService', '', 'class Report'],
  });
  const d = await discoverFiles(files);

  it('finds modules, the Spring app and the Postgres driver', () => {
    expect(d.name).toBe('acme-parent');
    expect(parts(d)).toEqual(['billing:app:spring', 'core:library:java', 'dep-postgres:store:postgres', 'reports:library:java']);
  });

  it('links modules by package imports (wildcards included) with evidence', async () => {
    const kotlin = await hasGrammar('kotlin');
    expect(links(d)).toEqual(['billing>core:imports', 'billing>dep-postgres:uses', ...(kotlin ? ['reports>billing:imports'] : [])]);
    expect(evidenceOf(d, 'billing', 'core')).toEqual(['billing/src/main/java/com/acme/billing/InvoiceService.java:3', 'billing/src/main/java/com/acme/billing/InvoiceService.java:4']);
    expect(evidenceOf(d, 'billing', 'dep-postgres')).toEqual(['billing/pom.xml:6']);
  });
});

describe('discoverFiles: Rails-like Ruby app', async () => {
  const files = repo({
    Gemfile: ["source 'https://rubygems.org'", "gem 'rails', '~> 7.1'", "gem 'pg'", 'group :development, :test do', "  gem 'sqlite3'", 'end', "gem 'redis'"],
    'app/models/user.rb': ['class User < ApplicationRecord', 'end'],
    'app/controllers/users_controller.rb': ["require_relative '../services/billing'", 'class UsersController < ApplicationController', 'end'],
    'app/services/billing.rb': ["require 'acme/payments'", 'class Billing', 'end'],
    'lib/acme/payments.rb': ["require 'redis'", 'module Acme', 'end'],
    'spec/models/user_spec.rb': ["require 'rails_helper'"],
  });

  it('is an app because of Rails; gems in dev groups are not services', async () => {
    const d = await discoverFiles(files, { depth: 'packages', name: 'shop' });
    expect(parts(d)).toEqual(['shop:app:-', 'dep-postgres:store:postgres', 'dep-redis:store:redis']);
    expect(d.parts.find((p) => p.id === 'shop')?.evidence.map((e) => `${e.file}:${e.line}`)).toEqual(['Gemfile:1', 'Gemfile:2']);
  });

  it('follows require_relative and lib requires between folders', async () => {
    const d = await discoverFiles(files, { name: 'shop' });
    expect(parts(d)).toEqual(['app-controllers:module:-', 'app-models:module:-', 'app-services:module:-', 'dep-postgres:store:postgres', 'dep-redis:store:redis', 'lib:module:-']);
    expect(links(d)).toEqual(['app-controllers>app-services:imports', 'app-controllers>dep-postgres:uses', 'app-services>lib:imports', 'lib>dep-redis:uses']);
    expect(evidenceOf(d, 'app-services', 'lib')).toEqual(['app/services/billing.rb:1']);
  });
});

describe('discoverFiles: Laravel-like PHP app', async () => {
  const d = await discoverFiles(
    repo({
      'composer.json': JSON.stringify(
        { name: 'acme/shop', require: { php: '^8.2', 'laravel/framework': '^11', 'predis/predis': '^2' }, autoload: { 'psr-4': { 'App\\': 'app/' } } },
        null,
        2,
      ),
      'app/Http/Controllers/OrderController.php': [
        '<?php',
        'namespace App\\Http\\Controllers;',
        '',
        'use App\\Models\\Order;',
        'use App\\Services\\{Billing, Mailer};',
        'use App\\Legacy\\Report;',
        'use Illuminate\\Http\\Request;',
      ],
      'app/Models/Order.php': ['<?php', 'namespace App\\Models;', 'class Order {}'],
      'app/Services/Billing.php': ['<?php', 'namespace App\\Services;', "require_once __DIR__ . '/../Legacy/Report.php';", 'class Billing {}'],
      'app/Services/Mailer.php': ['<?php', 'namespace App\\Services;', 'class Mailer {}'],
      'app/Legacy/Report.php': ['<?php', 'class Report {}'],
      'tests/Feature/OrderTest.php': ['<?php', 'use App\\Models\\Order;'],
    }),
  );

  it('uses the composer name, Laravel makes it a PHP app, predis is Redis', () => {
    expect(d.name).toBe('acme/shop');
    expect(parts(d)).toEqual(['app-http:module:php', 'app-legacy:module:php', 'app-models:module:php', 'app-services:module:php', 'dep-redis:store:redis']);
  });

  it('resolves use (group use included) by declared namespaces, then psr-4 folders, and require_once paths', () => {
    expect(links(d)).toEqual([
      'app-http>app-legacy:imports',
      'app-http>app-models:imports',
      'app-http>app-services:imports',
      'app-http>dep-redis:uses',
      'app-services>app-legacy:imports',
    ]);
    expect(evidenceOf(d, 'app-http', 'app-services')).toEqual(['app/Http/Controllers/OrderController.php:5']);
    expect(evidenceOf(d, 'app-http', 'app-legacy')).toEqual(['app/Http/Controllers/OrderController.php:6']);
    expect(evidenceOf(d, 'app-services', 'app-legacy')).toEqual(['app/Services/Billing.php:3']);
  });
});

describe('discoverFiles: Rust workspace', async () => {
  const d = await discoverFiles(
    repo({
      'Cargo.toml': ['[workspace]', 'members = ["crates/*"]'],
      'crates/api/Cargo.toml': [
        '[package]',
        'name = "acme-api"',
        '',
        '[dependencies]',
        'acme-core = { path = "../core" }',
        'axum = "0.7"',
        'sqlx = { version = "0.7", features = ["postgres", "runtime-tokio"] }',
        'redis = "0.24"',
        '',
        '[dev-dependencies]',
        'rusqlite = "0.30"',
      ],
      'crates/api/src/main.rs': ['use acme_core::models::User;', 'use crate::db::pool;', 'mod db;', 'fn main() {}'],
      'crates/api/src/db.rs': ['use redis::Commands;', 'use crate::main;', 'pub fn pool() {}'],
      'crates/core/Cargo.toml': ['[package]', 'name = "acme-core"', '', '[dependencies.serde]', 'version = "1"'],
      'crates/core/src/lib.rs': ['pub mod models;', 'use crate::models::User;'],
      'crates/core/src/models.rs': ['pub struct User;'],
    }),
    { name: 'acme' },
  );

  it('finds the binary crate (an app), the library crate and the services from features and use', () => {
    expect(parts(d)).toEqual(['crates-api:app:-', 'crates-core:library:-', 'dep-postgres:store:postgres', 'dep-redis:store:redis']);
  });

  it('links crates by path dependency and by use of the crate name; crate:: stays inside', () => {
    expect(links(d)).toEqual(['crates-api>crates-core:imports', 'crates-api>dep-postgres:uses', 'crates-api>dep-redis:uses']);
    expect(evidenceOf(d, 'crates-api', 'crates-core')).toEqual(['crates/api/Cargo.toml:5', 'crates/api/src/main.rs:1']);
    expect(evidenceOf(d, 'crates-api', 'dep-postgres')).toEqual(['crates/api/Cargo.toml:7']);
    expect(evidenceOf(d, 'crates-api', 'dep-redis')).toEqual(['crates/api/src/db.rs:1']);
  });
});

describe('discoverFiles: mixed monorepo (TypeScript, Python, Go)', async () => {
  const d = await discoverFiles(
    repo({
      'package.json': JSON.stringify({ name: 'mixed', private: true, workspaces: ['web'] }),
      'web/package.json': JSON.stringify({ name: 'web', scripts: { dev: 'vite' }, dependencies: { react: '^18' } }),
      'web/src/main.tsx': ["import React from 'react';", "import { App } from './ui/App';"],
      'web/src/ui/App.tsx': ["import { useState } from 'react';", "import { get } from '../api/client';", 'export const App = () => <div />;'],
      'web/src/api/client.ts': ['export const get = (u: string) => fetch(u);'],
      'api/pyproject.toml': ['[project]', 'name = "api"', 'dependencies = ["fastapi", "redis"]'],
      'api/app/main.py': ['from .routes import orders', 'from app.db.session import get_session'],
      'api/app/routes/orders.py': ['from ..db import session'],
      'api/app/db/session.py': ['import redis'],
      'worker/go.mod': ['module github.com/acme/worker', '', 'require github.com/segmentio/kafka-go v0.4.47'],
      'worker/cmd/worker/main.go': ['package main', '', 'import "github.com/acme/worker/internal/queue"', '', 'func main() { queue.Run() }'],
      'worker/internal/queue/queue.go': ['package queue', '', 'import kafka "github.com/segmentio/kafka-go"'],
      'worker/internal/jobs/jobs.go': ['package jobs'],
      'docker-compose.yml': ['services:', '  api:', '    build: ./api', '    depends_on: [cache]', '  cache:', '    image: redis:7'],
    }),
  );

  it('finds the parts of every language with their kinds and techs', () => {
    expect(parts(d)).toEqual([
      'api-app:app:fastapi',
      'api-app-db:module:python',
      'api-app-routes:module:python',
      'dep-kafka:queue:kafka',
      'dep-redis:store:redis',
      'web-src:app:react',
      'web-src-api:module:typescript',
      'web-src-ui:module:react',
      'worker-cmd:module:go',
      'worker-internal:module:go',
    ]);
  });

  it('links imports inside each language and to services', () => {
    expect(links(d)).toEqual([
      'api-app>api-app-db:imports',
      'api-app>api-app-routes:imports',
      'api-app>dep-redis:depends on',
      'api-app-db>dep-redis:uses',
      'api-app-routes>api-app-db:imports',
      'web-src>web-src-ui:imports',
      'web-src-ui>web-src-api:imports',
      'worker-cmd>worker-internal:imports',
      'worker-internal>dep-kafka:uses',
    ]);
    expect(evidenceOf(d, 'api-app', 'api-app-routes')).toEqual(['api/app/main.py:1']);
    expect(evidenceOf(d, 'worker-cmd', 'worker-internal')).toEqual(['worker/cmd/worker/main.go:3']);
  });
});

describe('pyproject.toml dependencies', () => {
  it.each([
    ['extras on the opening line', 'dependencies = ["uvicorn[standard]", "httpx",\n  "rich",\n]'],
    ['several strings on a later line', 'dependencies = [\n  "uvicorn[standard,x]>=1", "httpx",\n  "rich"]'],
    ['environment markers', "dependencies = [\"uvicorn\", \"httpx; python_version < '3.9'\", 'rich']"],
    ['a list that follows the array', 'dependencies = [\n  "uvicorn", "httpx", "rich" ]\nkeywords = [\n  "web",\n]'],
  ])('reads only the package names with %s', (_case, body) => {
    const manifest = parseManifest({ path: 'pyproject.toml', content: `[project]\n${body}\n` });
    expect(manifest?.deps.map((d) => d.name)).toEqual(['uvicorn', 'httpx', 'rich']);
  });
});

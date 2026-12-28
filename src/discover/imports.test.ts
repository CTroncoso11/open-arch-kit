import { describe, expect, it } from 'vitest';
import { scanImports, type FileFacts } from './imports.js';
import { hasGrammar } from './parse/engine.js';

const scan = (path: string, lines: string[]): Promise<FileFacts> => scanImports({ path, content: lines.join('\n') });
const specs = (facts: FileFacts): string[] => facts.imports.map((i) => `${i.evidence.line}:${i.kind === 'path' ? 'path:' : ''}${i.spec}`);

describe('scanImports: TypeScript and JavaScript', () => {
  it('finds static, re-export, side-effect, dynamic and require imports with their first line', async () => {
    const facts = await scan('src/a.ts', [
      'import {',
      '  a,',
      "} from './x.js';",
      'export * from "./y";',
      "import './side';",
      "const m = import('./dyn');",
      'const r = require(`./tpl`);',
      'const v = import(name);',
      'const w = require(`./a${b}`);',
      "import old = require('./old');",
      "// import { c } from './comment';",
      "/* require('./block') */",
      'const s = "import x from \'./string\'";',
      "const t = `import y from './template'`;",
    ]);
    expect(specs(facts)).toEqual(['1:./x.js', '4:./y', '5:./side', '6:./dyn', '7:./tpl', '10:./old']);
    expect(facts.imports[0]?.evidence).toEqual({ file: 'src/a.ts', line: 1, text: 'import {' });
  });

  it('reads .jsx with the JavaScript grammar and .tsx with TSX', async () => {
    expect(specs(await scan('a.jsx', ["import React from 'react';", 'export const A = () => <div />;']))).toEqual(['1:react']);
    expect(specs(await scan('a.tsx', ["import type { B } from './b';", 'export const A = (): JSX.Element => <B />;']))).toEqual(['1:./b']);
    expect(specs(await scan('a.cjs', ["const fs = require('node:fs');"]))).toEqual(['1:node:fs']);
  });

  it('reads only the <script> blocks of Vue and Svelte files, keeping line numbers', async () => {
    const facts = await scan('src/App.vue', [
      '<template>',
      "  <p>import x from './nope'</p>",
      '</template>',
      '<script setup lang="ts">',
      "import Child from './Child.vue';",
      '</script>',
    ]);
    expect(specs(facts)).toEqual(['5:./Child.vue']);
    expect(specs(await scan('Card.svelte', ['<script>', "  import { api } from '$lib/api';", '</script>', '<div />']))).toEqual(['2:$lib/api']);
  });
});

describe('scanImports: Python', () => {
  it('reads plain, from and relative imports', async () => {
    const facts = await scan('pkg/mod.py', [
      'import a.b, c as d',
      'from e.f import (g,',
      '  h as i)',
      'from . import x, y as z',
      'from ..pkg import q',
      'from .m import *',
      '"""',
      'import inside_docstring',
      '"""',
      '# import commented',
    ]);
    expect(specs(facts)).toEqual(['1:a.b', '1:c', '2:e.f', '4:.x', '4:.y', '5:..pkg', '6:.m']);
  });
});

describe('scanImports: Go', () => {
  it('reads single and grouped imports, with aliases and raw strings', async () => {
    const facts = await scan('main.go', ['package main', '', 'import "fmt"', '', 'import (', '\tx "github.com/a/b"', '\t_ `github.com/c/d`', '\t// "github.com/e/f"', ')']);
    expect(specs(facts)).toEqual(['3:fmt', '6:github.com/a/b', '7:github.com/c/d']);
  });
});

describe('scanImports: Java and Kotlin', () => {
  it('reads the package and the imports, static and wildcard included', async () => {
    const facts = await scan('src/main/java/com/acme/billing/Invoice.java', [
      'package com.acme.billing;',
      '',
      'import com.acme.core.Money;',
      'import static com.acme.util.Strings.trim;',
      'import com.acme.events.*;',
      '// import com.acme.nope.Gone;',
      'public class Invoice {}',
    ]);
    expect(facts.declares).toEqual(['com.acme.billing']);
    expect(specs(facts)).toEqual(['3:com.acme.core.Money', '4:com.acme.util.Strings.trim', '5:com.acme.events']);
  });

  it('reads Kotlin package headers and imports', async () => {
    if (!(await hasGrammar('kotlin'))) return;
    const facts = await scan('src/main/kotlin/Report.kt', ['package com.acme.reports', '', 'import com.acme.billing.Invoice', 'import com.acme.util.*', 'import com.acme.core.Money as Cash', '', 'fun main() {}']);
    expect(facts.declares).toEqual(['com.acme.reports']);
    expect(specs(facts)).toEqual(['3:com.acme.billing.Invoice', '4:com.acme.util', '5:com.acme.core.Money']);
  });
});

describe('scanImports: C#', () => {
  it('reads file-scoped and nested namespaces and every form of using', async () => {
    const facts = await scan('src/Api/Program.cs', [
      'global using System.Text;',
      'using static System.Math;',
      'using Models = Acme.Core.Models;',
      'using Acme.Core;',
      '// using Acme.Hidden;',
      'namespace Acme.Api;',
    ]);
    expect(facts.declares).toEqual(['Acme.Api']);
    expect(specs(facts)).toEqual(['1:System.Text', '2:System.Math', '3:Acme.Core.Models', '4:Acme.Core']);
    const nested = await scan('Lib.cs', ['namespace Acme.Lib', '{', '    namespace Inner { }', '}']);
    expect(nested.declares).toEqual(['Acme.Lib', 'Acme.Lib.Inner']);
  });
});

describe('scanImports: PHP', () => {
  it('reads namespaces, use (group use included) and literal require/include paths', async () => {
    const facts = await scan('app/Http/Controllers/UserController.php', [
      '<?php',
      'namespace App\\Http\\Controllers;',
      'use App\\Models\\User;',
      'use App\\Services\\{Billing, Mailer as M};',
      'use function App\\Support\\helper;',
      "require_once __DIR__ . '/../bootstrap.php';",
      'include "lib/legacy.php";',
      'require $dynamic;',
      "// use App\\Hidden;",
    ]);
    expect(facts.declares).toEqual(['App\\Http\\Controllers']);
    expect(specs(facts)).toEqual([
      '3:App\\Models\\User',
      '4:App\\Services\\Billing',
      '4:App\\Services\\Mailer',
      '5:App\\Support\\helper',
      '6:path:./../bootstrap.php',
      '7:path:lib/legacy.php',
    ]);
  });
});

describe('scanImports: Ruby', () => {
  it('reads require and require_relative with string literals only', async () => {
    const facts = await scan('app/models/user.rb', ["require 'pg'", "require_relative '../lib/billing'", 'require "acme/core"', 'require name', "# require 'hidden'", 'require("paren")']);
    expect(specs(facts)).toEqual(['1:pg', '2:path:../lib/billing', '3:acme/core', '6:paren']);
  });
});

describe('scanImports: Rust', () => {
  it('reads use declarations: crate paths, lists, aliases and wildcards', async () => {
    const facts = await scan('crates/app/src/main.rs', [
      'use crate::render::arch;',
      'use core_lib::{models::User, db};',
      'use serde::Serialize as S;',
      'use tokio::*;',
      '// use hidden::Thing;',
      'fn main() {}',
    ]);
    expect(specs(facts)).toEqual(['1:crate::render::arch', '2:core_lib::models::User', '2:core_lib::db', '3:serde::Serialize', '4:tokio']);
  });
});

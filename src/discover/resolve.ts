import { langOf, type FileFacts, type Lang, type RawImport } from './imports.js';
import { applyAlias, isTsconfig, parseTsconfigPaths, type AliasRule } from './manifests.js';
import { ROOT_DIR, dirOf, isOutside, isUnder, joinPath, type SourceFile, type TechKey } from './model.js';
import { NAMESPACE_SEP } from './parse/languages.js';
import type { Layout, PackageIndex, Pkg } from './parts.js';
import { serviceTech } from './services.js';

/** Where an import points: a part (by source) or a data or messaging service. */
export type Target = { source: string } | { tech: TechKey };

export type Resolver = (file: string, imp: RawImport) => Target[];

const JS_EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte'];
const JS_TO_TS: [RegExp, string[]][] = [
  [/\.js$/, ['.ts', '.tsx']],
  [/\.jsx$/, ['.tsx']],
  [/\.mjs$/, ['.mts']],
  [/\.cjs$/, ['.cts']],
];
/** Extensions tried after a path import, per language. */
const PATH_EXTS: Partial<Record<Lang, string[]>> = { ruby: ['.rb', ''], php: ['', '.php'] };

const npmName = (spec: string): string => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
const rustCrate = (name: string): string => name.replace(/-/g, '_');

function allDirs(files: SourceFile[]): Set<string> {
  const dirs = new Set<string>();
  for (const f of files) for (let d = dirOf(f.path); d !== ROOT_DIR && !dirs.has(d); d = dirOf(d)) dirs.add(d);
  return dirs;
}

function aliasRules(files: SourceFile[]): Map<string, AliasRule[]> {
  const aliases = new Map<string, AliasRule[]>();
  for (const f of files.filter((x) => isTsconfig(x.path))) {
    const rules = parseTsconfigPaths(f);
    if (rules.length > 0) aliases.set(dirOf(f.path), rules);
  }
  return aliases;
}

/** Turns the imports of every language into links: relative paths, workspace packages, declared namespaces and service clients. */
export function createResolver(files: SourceFile[], index: PackageIndex, layout: Layout, facts: ReadonlyMap<string, FileFacts>): Resolver {
  const fileSet = new Set(files.map((f) => f.path));
  const dirSet = allDirs(files);
  const aliases = aliasRules(files);
  const byLang = (lang: Lang): Pkg[] => index.packages.filter((p) => p.lang === lang);
  const jsWorkspace = new Map(byLang('js').map((p) => [p.name, p]));
  const crates = new Map(byLang('rust').map((p) => [rustCrate(p.name), p]));
  const pythonRoots = byLang('python').flatMap((p) => [p.dir, joinPath(p.dir, 'src')]);
  const namespaces = new Map<string, Set<string>>();
  for (const [path, f] of facts) {
    const lang = langOf(path);
    const owner = layout.ownerOf(path);
    if (lang === undefined || owner === undefined) continue;
    for (const ns of f.declares) {
      const key = `${lang}\u0000${ns}`;
      namespaces.set(key, (namespaces.get(key) ?? new Set()).add(owner));
    }
  }

  const part = (source: string | undefined): Target[] => (source === undefined ? [] : [{ source }]);
  const service = (lang: Lang, name: string): Target[] => {
    const tech = serviceTech(lang, name);
    return tech === undefined ? [] : [{ tech }];
  };
  const representative = (pkg: Pkg | undefined): Target[] => part(pkg && layout.representative(pkg));
  /** The owner of the first candidate that is a file, else of the first that is a folder. */
  const ownerOfAny = (candidates: string[]): string | undefined => {
    const inside = candidates.filter((c) => !isOutside(c));
    const file = inside.find((c) => fileSet.has(c));
    if (file !== undefined) return layout.ownerOf(file);
    const dir = inside.find((c) => dirSet.has(c));
    return dir === undefined ? undefined : layout.ownerOf(dir, true);
  };
  const withExts = (base: string, exts: string[]): string[] => exts.map((e) => `${base}${e}`);

  const jsPath = (base: string): Target[] => {
    if (isOutside(base)) return [];
    const swapped = JS_TO_TS.flatMap(([re, exts]) => (re.test(base) ? exts.map((e) => base.replace(re, e)) : []));
    const found = [base, ...swapped, ...withExts(base, JS_EXTS), ...withExts(`${base}/index`, JS_EXTS)].find((c) => fileSet.has(c));
    return part(layout.ownerOf(found ?? base));
  };
  const aliasRulesFor = (path: string): AliasRule[] => {
    for (let d = dirOf(path); ; d = dirOf(d)) {
      const rules = aliases.get(d);
      if (rules) return rules;
      if (d === ROOT_DIR) return [];
    }
  };
  const resolveJs = (file: string, spec: string): Target[] => {
    if (spec.startsWith('.')) return jsPath(joinPath(dirOf(file), spec));
    const aliased = applyAlias(aliasRulesFor(file), spec);
    if (aliased !== undefined) return jsPath(aliased);
    if (spec.startsWith('node:') || spec.startsWith('/')) return [];
    const pkg = jsWorkspace.get(npmName(spec));
    return pkg ? representative(pkg) : service('js', npmName(spec));
  };

  const pythonModule = (path: string): string | undefined => ownerOfAny([`${path}.py`, path]);
  const resolvePython = (file: string, spec: string): Target[] => {
    const dots = /^\.*/.exec(spec)?.[0].length ?? 0;
    const segments = spec.slice(dots).split('.').filter(Boolean);
    if (dots > 0) {
      let base = dirOf(file);
      for (let i = 1; i < dots; i++) base = dirOf(base);
      return part(pythonModule(joinPath(base, segments.join('/') || '.')));
    }
    for (const root of pythonRoots) {
      for (let n = segments.length; n > 0; n--) {
        const local = pythonModule(joinPath(root, segments.slice(0, n).join('/')));
        if (local !== undefined) return part(local);
      }
    }
    const [top = '', second, third] = segments;
    return service('python', top === 'google' && second === 'cloud' && third ? `google-cloud-${third}` : top);
  };

  const resolveGo = (spec: string): Target[] => {
    for (const pkg of index.packages) {
      const mod = pkg.goModule;
      if (mod === undefined || (spec !== mod && !spec.startsWith(`${mod}/`))) continue;
      return part(layout.ownerOf(joinPath(pkg.dir, spec.slice(mod.length + 1) || '.'), true));
    }
    return service('go', spec);
  };

  /** Longest declared package or namespace that is a prefix of `spec`. */
  const declaredOwners = (lang: Lang, spec: string, sep: string): Target[] => {
    const segments = spec.split(sep);
    for (let n = segments.length; n > 0; n--) {
      const owners = namespaces.get(`${lang}\u0000${segments.slice(0, n).join(sep)}`);
      if (owners) return [...owners].sort().map((source) => ({ source }));
    }
    return [];
  };
  const psr4 = (file: string, spec: string): Target[] => {
    for (const root of index.packageOf(file)?.namespaceRoots ?? []) {
      if (spec !== root.prefix && !spec.startsWith(`${root.prefix}\\`)) continue;
      const rest = spec.slice(root.prefix.length + 1).split('\\').join('/');
      const base = rest ? joinPath(root.dir, rest) : root.dir;
      return part(ownerOfAny([`${base}.php`, base, dirOf(base)]));
    }
    return [];
  };
  const resolveNamespace = (lang: Lang, file: string, spec: string, sep: string): Target[] => {
    const local = declaredOwners(lang, spec, sep);
    if (local.length > 0) return local;
    return lang === 'php' ? psr4(file, spec) : service(lang, spec);
  };

  const resolvePath = (lang: Lang, file: string, spec: string): Target[] => {
    const exts = PATH_EXTS[lang] ?? [''];
    const pkgDir = index.packageOf(file)?.dir ?? ROOT_DIR;
    const bases = spec.startsWith('.') ? [joinPath(dirOf(file), spec)] : [joinPath(dirOf(file), spec), joinPath(pkgDir, spec)];
    return part(ownerOfAny(bases.flatMap((b) => withExts(b, exts))));
  };

  const resolveRuby = (file: string, spec: string): Target[] => {
    const own = index.packageOf(file);
    const roots = [...(own ? [own] : []), ...byLang('ruby').filter((p) => p !== own)].flatMap((p) => [joinPath(p.dir, 'lib'), p.dir]);
    const local = ownerOfAny(roots.flatMap((r) => withExts(joinPath(r, spec), ['.rb', ''])));
    return local === undefined ? service('ruby', spec.split('/')[0] ?? spec) : part(local);
  };

  const resolveRust = (file: string, spec: string): Target[] => {
    const [first = '', second] = spec.split('::');
    if (first === 'crate') {
      const pkg = index.packageOf(file);
      if (!pkg || second === undefined || !/^\w+$/.test(second)) return [];
      const base = joinPath(pkg.dir, `src/${second}`);
      return part(ownerOfAny([`${base}.rs`, `${base}/mod.rs`, base]));
    }
    if (first === 'self' || first === 'super') return [];
    const crate = crates.get(first);
    if (crate) return isUnder(file, crate.dir) ? [] : representative(crate);
    return service('rust', first);
  };

  return (file, imp) => {
    const lang = langOf(file);
    if (lang === undefined) return [];
    if (imp.kind === 'path') return resolvePath(lang, file, imp.spec);
    const sep = NAMESPACE_SEP[lang];
    if (sep !== undefined) return resolveNamespace(lang, file, imp.spec, sep);
    switch (lang) {
      case 'js':
        return resolveJs(file, imp.spec);
      case 'python':
        return resolvePython(file, imp.spec);
      case 'go':
        return resolveGo(imp.spec);
      case 'ruby':
        return resolveRuby(file, imp.spec);
      case 'rust':
        return resolveRust(file, imp.spec);
      default:
        return [];
    }
  };
}

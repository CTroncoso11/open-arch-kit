import { langOf, type FileFacts, type Lang } from './imports.js';
import {
  dockerfileEvidence,
  isDockerfile,
  isPnpmWorkspace,
  isTsconfig,
  parseManifest,
  type DeclaredDep,
  type DeclaredRef,
  type NamespaceRoot,
  type PackageManifest,
} from './manifests.js';
import {
  ROOT_DIR,
  baseName,
  byText,
  dirOf,
  evidence,
  firstLine,
  isUnder,
  joinPath,
  stripScope,
  type DiscoveredPart,
  type Evidence,
  type PartKind,
  type SourceFile,
  type TechKey,
} from './model.js';
import { frameworkOf, languageTech } from './services.js';
import { fileRole, isProductionSource } from './walk.js';

/** A folder with a manifest (or the repo root when code lives outside every package). */
export interface Pkg {
  dir: string;
  name: string;
  title: string;
  lang: Lang;
  tech?: TechKey;
  typescript: boolean;
  deps: DeclaredDep[];
  refs: DeclaredRef[];
  namespaceRoots: NamespaceRoot[];
  goModule?: string;
  workspaceRoot: boolean;
  runs: Evidence[];
  evidence: Evidence[];
  files: SourceFile[];
}

export interface PackageIndex {
  packages: Pkg[];
  packageOf: (path: string) => Pkg | undefined;
}

export type PartDraft = Omit<DiscoveredPart, 'id'>;

export interface Layout {
  parts: PartDraft[];
  /** Source of the part that owns a file (or a folder, with `isDir`). */
  ownerOf: (path: string, isDir?: boolean) => string | undefined;
  /** The part that stands for the whole package: itself, its root part, or its first module. */
  representative: (pkg: Pkg) => string | undefined;
}

const SOURCE_ROOTS = ['src', 'lib', 'app'];
/** Files that only exist in programs: Python `__main__`, Rust binaries, a PHP front controller. */
const ENTRY_FILE = /(?:^|\/)__main__\.py$|(?:^|\/)src\/main\.rs$|(?:^|\/)src\/bin\/[^/]+\.rs$|(?:^|\/)public\/index\.php$/;
const TS_FILE = /\.[cm]?tsx?$/;
const JSX_FILE = /\.[jt]sx$/;

const depth = (dir: string): number => (dir === ROOT_DIR ? 0 : dir.split('/').length);

function dominantLang(files: SourceFile[]): Lang {
  const counts = new Map<Lang, number>();
  for (const f of files) {
    const lang = langOf(f.path);
    if (lang) counts.set(lang, (counts.get(lang) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'js';
}

function runReasons(manifests: PackageManifest[], files: SourceFile[], lang: Lang, deps: DeclaredDep[]): Evidence[] {
  const reasons = manifests.flatMap((m) => (m.runs ? [m.runs] : []));
  const framework = frameworkOf(lang, manifests.flatMap((m) => m.allDeps));
  if (framework?.runs) {
    const dep = deps.find((d) => d.name === framework.dep);
    if (dep) reasons.push(dep.evidence);
  }
  for (const f of files) {
    if (ENTRY_FILE.test(f.path)) reasons.push(firstLine(f));
    if (lang === 'go' && f.path.endsWith('.go')) {
      const lines = f.content.split(/\r?\n/);
      const index = lines.findIndex((l) => /^package\s+main\b/.test(l));
      if (index >= 0) reasons.push(evidence(f.path, index + 1, lines[index] ?? ''));
    }
  }
  return reasons;
}

/** Finds the packages and gives every production source file to the deepest package folder that holds it. */
export function buildPackages(files: SourceFile[], rootName: string): PackageIndex {
  const manifests = new Map<string, PackageManifest[]>();
  const tsconfigDirs = new Set<string>();
  const pnpmRoots = new Set<string>();
  for (const f of files) {
    if (fileRole(f.path) !== 'manifest') continue;
    const dir = dirOf(f.path);
    if (isTsconfig(f.path)) tsconfigDirs.add(dir);
    if (isPnpmWorkspace(f.path)) pnpmRoots.add(dir);
    const parsed = parseManifest(f);
    if (parsed) manifests.set(dir, [...(manifests.get(dir) ?? []), parsed]);
  }
  const sources = files.filter((f) => isProductionSource(f.path));
  const dirs = [...manifests.keys()];
  if (!dirs.includes(ROOT_DIR) && sources.some((f) => !dirs.some((d) => isUnder(f.path, d)))) dirs.push(ROOT_DIR);
  const deepestFirst = dirs.sort((a, b) => depth(b) - depth(a) || byText(a, b));
  const dirOwning = (path: string): string | undefined => deepestFirst.find((d) => isUnder(path, d));

  const owned = new Map<string, SourceFile[]>();
  for (const f of sources) {
    const dir = dirOwning(f.path);
    if (dir !== undefined) owned.set(dir, [...(owned.get(dir) ?? []), f]);
  }
  const dockerRuns = new Map<string, Evidence[]>();
  for (const f of files.filter((x) => isDockerfile(x.path))) {
    const dir = dirOwning(f.path);
    if (dir !== undefined) dockerRuns.set(dir, [...(dockerRuns.get(dir) ?? []), dockerfileEvidence(f)]);
  }

  const packages = deepestFirst.flatMap((dir): Pkg[] => {
    const pkgFiles = owned.get(dir) ?? [];
    if (pkgFiles.length === 0) return [];
    const list = manifests.get(dir) ?? [];
    const lang = list[0]?.lang ?? dominantLang(pkgFiles);
    const deps = list.flatMap((m) => m.deps);
    const name = list.find((m) => m.name !== undefined)?.name ?? (dir === ROOT_DIR ? rootName : baseName(dir));
    const typescript = tsconfigDirs.has(dir) || pkgFiles.some((f) => TS_FILE.test(f.path));
    const workspaceRoot = list.some((m) => m.workspaceRoot) || pnpmRoots.has(dir);
    const runs = workspaceRoot ? [] : [...runReasons(list, pkgFiles, lang, deps), ...(dockerRuns.get(dir) ?? [])];
    return [
      {
        dir,
        name,
        title: stripScope(name),
        lang,
        tech: frameworkOf(lang, list.flatMap((m) => m.allDeps))?.tech ?? languageTech(lang, typescript),
        typescript,
        deps,
        refs: list.flatMap((m) => m.refs ?? []),
        namespaceRoots: list.flatMap((m) => m.namespaceRoots ?? []),
        goModule: list.find((m) => m.goModule !== undefined)?.goModule,
        workspaceRoot,
        runs,
        evidence: list.length > 0 ? list.map((m) => m.evidence) : pkgFiles[0] ? [firstLine(pkgFiles[0])] : [],
        files: pkgFiles,
      },
    ];
  });
  return {
    packages: [...packages].sort((a, b) => byText(a.dir, b.dir)),
    packageOf: (path) => packages.find((p) => isUnder(path, p.dir)),
  };
}

interface PackageLayout {
  srcRoot: string;
  modules: string[];
  rootPart?: string;
  whole?: string;
}

/** The source folder (src, lib or app) that holds the most files of the package; the package folder when none does. */
function sourceRoot(pkg: Pkg): string {
  const counted = SOURCE_ROOTS.map((s) => joinPath(pkg.dir, s)).map((root) => ({ root, n: pkg.files.filter((f) => isUnder(f.path, root)).length }));
  const best = counted.reduce((a, b) => (b.n > a.n ? b : a));
  return best.n > 0 ? best.root : pkg.dir;
}

const relTo = (path: string, dir: string): string => (dir === ROOT_DIR ? path : path.slice(dir.length + 1));

function moduleTech(pkg: Pkg, files: SourceFile[], facts: ReadonlyMap<string, FileFacts>): TechKey | undefined {
  const react = files.some((f) => JSX_FILE.test(f.path) && (facts.get(f.path)?.imports ?? []).some((i) => i.spec === 'react' || i.spec.startsWith('react/')));
  return react ? 'react' : languageTech(pkg.lang, pkg.typescript);
}

/** One part per package, or (depth `modules`) one per code folder of the package's source root, one per other source root (Rails `lib`) and one for its loose files. */
export function buildParts(index: PackageIndex, mode: 'packages' | 'modules', facts: ReadonlyMap<string, FileFacts>): Layout {
  const parts: PartDraft[] = [];
  const layouts = new Map<string, PackageLayout>();
  for (const pkg of index.packages) {
    const kind: PartKind = pkg.runs.length > 0 ? 'app' : 'library';
    const srcRoot = sourceRoot(pkg);
    const otherRoots = srcRoot === pkg.dir ? [] : SOURCE_ROOTS.map((s) => joinPath(pkg.dir, s)).filter((r) => r !== srcRoot);
    const folders = new Map<string, SourceFile[]>();
    const loose: SourceFile[] = [];
    for (const f of pkg.files) {
      const rel = isUnder(f.path, srcRoot) ? relTo(f.path, srcRoot) : undefined;
      const slash = rel?.indexOf('/') ?? -1;
      const folder = rel === undefined ? otherRoots.find((r) => isUnder(f.path, r)) : slash < 0 ? undefined : joinPath(srcRoot, rel.slice(0, slash));
      if (folder !== undefined) folders.set(folder, [...(folders.get(folder) ?? []), f]);
      else if (rel !== undefined) loose.push(f);
    }
    const pkgEvidence = [...pkg.evidence, ...pkg.runs];
    if (mode === 'packages' || folders.size < 2) {
      parts.push({ source: pkg.dir, title: pkg.title, kind, tech: pkg.tech, files: pkg.files.length, evidence: pkgEvidence });
      layouts.set(pkg.dir, { srcRoot, modules: [], whole: pkg.dir });
      continue;
    }
    const modules = [...folders.keys()].sort(byText);
    for (const source of modules) {
      const files = folders.get(source) ?? [];
      const first = files[0];
      parts.push({
        source,
        title: baseName(source),
        kind: 'module',
        tech: moduleTech(pkg, files, facts),
        files: files.length,
        group: pkg.name,
        evidence: first ? [firstLine(first)] : [],
      });
    }
    if (loose.length > 0) {
      parts.push({ source: srcRoot, title: `${pkg.title} (raíz)`, kind, tech: pkg.tech, files: loose.length, group: pkg.name, evidence: pkgEvidence });
    }
    layouts.set(pkg.dir, { srcRoot, modules, rootPart: loose.length > 0 ? srcRoot : undefined });
  }

  const ownerOf = (path: string, isDir = false): string | undefined => {
    const pkg = index.packageOf(path);
    const layout = pkg && layouts.get(pkg.dir);
    if (!layout) return undefined;
    if (layout.whole !== undefined) return layout.whole;
    const module = layout.modules.find((m) => isUnder(path, m));
    if (module !== undefined) return module;
    const loose = isDir ? isUnder(layout.srcRoot, path) : dirOf(path) === layout.srcRoot;
    return loose ? layout.rootPart : undefined;
  };
  const representative = (pkg: Pkg): string | undefined => {
    const layout = layouts.get(pkg.dir);
    return layout && (layout.whole ?? layout.rootPart ?? layout.modules[0]);
  };
  return { parts, ownerOf, representative };
}

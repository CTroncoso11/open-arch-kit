import { parseCompose, type ComposeService } from './compose.js';
import type { FileFacts } from './imports.js';
import { isCompose, type DeclaredRef } from './manifests.js';
import { byText, type Evidence, type LinkLabel, type SourceFile, type TechKey } from './model.js';
import type { Layout, PackageIndex, Pkg } from './parts.js';
import { createResolver } from './resolve.js';
import { imageTech, serviceTech } from './services.js';

export interface LinkDraft {
  from: string;
  to: string;
  label: LinkLabel;
  evidence: Evidence[];
}

export interface Graph {
  /** Evidence per external service technology. */
  deps: Map<TechKey, Evidence[]>;
  links: LinkDraft[];
}

type ComposeTarget = { pkg: Pkg } | { tech: TechKey; evidence: Evidence };

export interface ComposeFile {
  services: ComposeService[];
  targets: Map<string, ComposeTarget>;
}

export const depSource = (tech: TechKey): string => `dep:${tech}`;

/** Everything seen between one pair of parts. */
interface PairFindings {
  from: string;
  to: string;
  labels: Set<LinkLabel>;
  evidence: Evidence[];
}

/** The most informative label of a pair: real use, then a network call, then an import, then a startup dependency. */
function chooseLabel(seen: ReadonlySet<LinkLabel>): LinkLabel {
  if (seen.has('uses')) return 'uses';
  if (seen.has('calls')) return 'calls';
  if (seen.has('imports')) return 'imports';
  return 'depends on';
}

/** Reads the compose files: maps every service to a package (build context) or a data service (image), and marks built packages as apps. */
export function prepareCompose(files: SourceFile[], index: PackageIndex): ComposeFile[] {
  return files
    .filter((f) => isCompose(f.path))
    .map((file) => {
      const services = parseCompose(file);
      const targets = new Map<string, ComposeTarget>();
      for (const s of services) {
        const tech = s.image ? imageTech(s.image.value) : undefined;
        const pkg = s.build ? (index.packages.find((p) => p.dir === s.build?.value) ?? index.packageOf(s.build.value)) : undefined;
        if (pkg && s.build) {
          targets.set(s.name, { pkg });
          if (!pkg.workspaceRoot) pkg.runs.push(s.build.evidence);
        } else if (tech && s.image) targets.set(s.name, { tech, evidence: s.image.evidence });
      }
      return { services, targets };
    });
}

/** Links between parts from imports, declared service dependencies and docker-compose. Keys are part sources. */
export function collectLinks(
  files: SourceFile[],
  index: PackageIndex,
  layout: Layout,
  facts: ReadonlyMap<string, FileFacts>,
  compose: ComposeFile[],
): Graph {
  const pairs = new Map<string, PairFindings>();
  const deps = new Map<TechKey, Evidence[]>();
  const resolve = createResolver(files, index, layout, facts);

  const addDep = (tech: TechKey, ev: Evidence): void => {
    const known = deps.get(tech);
    if (known) known.push(ev);
    else deps.set(tech, [ev]);
  };
  const link = (from: string | undefined, to: string | undefined, label: LinkLabel, ev: Evidence): void => {
    if (from === undefined || to === undefined || from === to) return;
    const key = JSON.stringify([from, to]);
    const pair = pairs.get(key);
    if (!pair) pairs.set(key, { from, to, labels: new Set([label]), evidence: [ev] });
    else {
      pair.labels.add(label);
      pair.evidence.push(ev);
    }
  };
  const refTarget = (pkg: Pkg, ref: DeclaredRef): Pkg | undefined =>
    (ref.dir !== undefined ? index.packages.find((p) => p.dir === ref.dir) : undefined) ??
    (ref.name !== undefined ? index.packages.find((p) => p !== pkg && p.lang === pkg.lang && p.name === ref.name) : undefined);

  for (const pkg of index.packages) {
    const usedTech = new Set<TechKey>();
    for (const file of pkg.files) {
      const from = layout.ownerOf(file.path);
      if (from === undefined) continue;
      for (const imp of facts.get(file.path)?.imports ?? []) {
        for (const target of resolve(file.path, imp)) {
          if ('tech' in target) {
            addDep(target.tech, imp.evidence);
            usedTech.add(target.tech);
            link(from, depSource(target.tech), 'uses', imp.evidence);
          } else link(from, target.source, 'imports', imp.evidence);
        }
      }
    }
    for (const dep of pkg.deps) {
      const tech = serviceTech(pkg.lang, dep.name);
      if (tech === undefined) continue;
      addDep(tech, dep.evidence);
      if (!usedTech.has(tech)) link(layout.representative(pkg), depSource(tech), 'uses', dep.evidence);
    }
    for (const ref of pkg.refs) {
      const target = refTarget(pkg, ref);
      if (target) link(layout.representative(pkg), layout.representative(target), 'imports', ref.evidence);
    }
  }

  for (const c of compose) {
    const sourceOf = (name: string): string | undefined => {
      const target = c.targets.get(name);
      if (!target) return undefined;
      if ('pkg' in target) return layout.representative(target.pkg);
      addDep(target.tech, target.evidence);
      return depSource(target.tech);
    };
    for (const s of c.services) {
      const from = sourceOf(s.name);
      for (const d of s.dependsOn) link(from, sourceOf(d.value), 'depends on', d.evidence);
    }
  }

  const links = Array.from(pairs.values(), ({ from, to, labels, evidence }): LinkDraft => ({ from, to, label: chooseLabel(labels), evidence }));
  return { deps, links: links.sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to)) };
}

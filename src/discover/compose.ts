import { dirOf, evidence, joinPath, type Evidence, type SourceFile } from './model.js';

interface Located {
  value: string;
  evidence: Evidence;
}

export interface ComposeService {
  name: string;
  image?: Located;
  /** Build context as a repo-relative folder. */
  build?: Located;
  dependsOn: Located[];
}

const unquote = (text: string): string => text.trim().replace(/^(["'])(.*)\1$/, '$2');
const indentOf = (line: string): number => /^ */.exec(line)?.[0].length ?? 0;

/** Reads the `services:` of a docker-compose file: image, build context and `depends_on` (list, map or inline forms). */
export function parseCompose(file: SourceFile): ComposeService[] {
  const services: ComposeService[] = [];
  const baseDir = dirOf(file.path);
  let inServices = false;
  let serviceIndent = -1;
  let propIndent = -1;
  let nestedIndent = -1;
  let key = '';
  let current: ComposeService | undefined;
  const located = (value: string, i: number, line: string): Located => ({ value, evidence: evidence(file.path, i + 1, line) });

  file.content.split(/\r?\n/).forEach((line, i) => {
    const text = line.replace(/(^|\s)#.*$/, '').trim();
    if (text === '') return;
    const indent = indentOf(line);
    if (indent === 0) {
      inServices = /^services\s*:\s*$/.test(text);
      current = undefined;
      serviceIndent = -1;
      return;
    }
    if (!inServices) return;
    if (serviceIndent < 0) serviceIndent = indent;
    if (indent <= serviceIndent) {
      const name = /^["']?([\w.-]+)["']?\s*:\s*$/.exec(text)?.[1];
      current = name === undefined ? undefined : { name, dependsOn: [] };
      if (current) services.push(current);
      propIndent = -1;
      return;
    }
    if (!current) return;
    if (propIndent < 0) propIndent = indent;
    if (indent <= propIndent) {
      const kv = /^([\w-]+)\s*:\s*(.*)$/.exec(text);
      key = kv?.[1] ?? '';
      const value = unquote(kv?.[2] ?? '');
      nestedIndent = -1;
      if (key === 'image' && value) current.image = located(value, i, line);
      if (key === 'build') current.build = located(joinPath(baseDir, value || '.'), i, line);
      if (key === 'depends_on' && value.startsWith('[')) {
        for (const name of value.replace(/[[\]]/g, '').split(',').map(unquote).filter(Boolean)) current.dependsOn.push(located(name, i, line));
      }
      return;
    }
    if (nestedIndent < 0) nestedIndent = indent;
    if (key === 'build') {
      const context = /^context\s*:\s*(.+)$/.exec(text)?.[1];
      if (context) current.build = located(joinPath(baseDir, unquote(context)), i, line);
    }
    if (key === 'depends_on' && indent === nestedIndent) {
      const name = /^-\s*(.+)$/.exec(text)?.[1] ?? /^([^:]+):\s*$/.exec(text)?.[1];
      if (name) current.dependsOn.push(located(unquote(name), i, line));
    }
  });
  return services;
}

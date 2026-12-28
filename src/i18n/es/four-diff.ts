import type { FourChangeKind } from '../../model/four-diff.js';

const NAMES: Readonly<Record<FourChangeKind, { name: string; end: 'a' | 'o' }>> = {
  values: { name: 'constante', end: 'a' },
  templates: { name: 'plantilla', end: 'a' },
  transitions: { name: 'transición', end: 'a' },
  effects: { name: 'efecto', end: 'o' },
  packages: { name: 'paquete', end: 'o' },
};
const said = (kind: FourChangeKind, name: string, done: string): string => `${NAMES[kind].name} ${name} ${done}${NAMES[kind].end}`;

/** What a comparison says about the definitions of format 4, in one line. */
export const fourDiffEs = {
  added: (kind: FourChangeKind, name: string) => said(kind, name, 'agregad'),
  removed: (kind: FourChangeKind, name: string) => said(kind, name, 'borrad'),
  changed: (kind: FourChangeKind, name: string) => said(kind, name, 'cambiad'),
  value: (name: string, from: string, to: string) => `constante ${name}: "${from}" → "${to}"`,
  packageVersion: (name: string, from: number, to: number) => `paquete ${name}: versión ${from} → ${to}`,
  inPage: (page: string, change: string) => `página ${page}: ${change}`,
  parts: {
    palette: 'paleta',
    colors: 'colores',
    styles: 'estilos',
    motions: 'animaciones',
    packets: 'paquetes de datos',
    icons: 'íconos',
    values: 'constantes',
    templates: 'plantillas',
    transitions: 'transiciones',
    effects: 'efectos',
  },
};

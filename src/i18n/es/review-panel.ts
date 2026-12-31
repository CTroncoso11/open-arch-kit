import { counted } from 'oak-format/engine/i18n/counted.js';

const findings = (n: number): string => counted(n, 'hallazgo', 'hallazgos');

export const reviewEs = {
  /** The name of the button that opens it, with what is waiting. */
  button: (n: number, worst: string) => `Revisión visual: ${findings(n)}, el peor es ${worst}`,
  checking: 'Mirando el dibujo…',
  count: findings,
  fine: 'Todo se ve bien.',
  incomplete: 'No se pudo revisar todo:',
  pending: (reason: string, count: number) => (count > 1 ? `${reason} (${count} veces)` : reason),
  failed: 'No se pudo revisar el dibujo.',
  notHere: 'Esta página no se puede revisar aquí.',
  again: 'Revisar otra vez',
  list: 'Hallazgos',
  /** What a finding is of when it is of no element. */
  drawing: 'todo el dibujo',
  severity: { critical: 'Crítico', high: 'Alto', medium: 'Medio', info: 'Consejo' },
  worst: { critical: 'crítico', high: 'alto', medium: 'medio', info: 'un consejo' },
  /** Shows the findings that are not in the list yet. */
  more: (n: number) => `Ver ${n} más`,
  moreOf: (n: number, severity: string) => `Ver ${n} más de ${severity}`,
  fix: 'Arreglar',
  fixOf: (message: string) => `Arreglar: ${message}`,
  fixAll: 'Arreglar todo',
  proposal: {
    title: 'Arreglo propuesto',
    searching: 'Buscando un arreglo…',
    changes: (names: string) => `Cambia: ${names}`,
    counts: (before: number, after: number) => `${findings(before)} → ${after}`,
    again: 'El diagrama cambió. Este arreglo es nuevo: míralo antes de aplicarlo.',
    none: 'No hay un arreglo automático.',
    failed: 'No se pudo buscar un arreglo.',
    apply: 'Aplicar',
    cancel: 'Cancelar',
    close: 'Cerrar',
    applied: 'Arreglo aplicado',
    left: (n: number) => (n === 1 ? 'Queda 1 sin arreglar:' : `Quedan ${n} sin arreglar:`),
    reasons: {
      manual: 'Una persona puso esta línea a mano, así que no se toca.',
      'no-way': 'No se encontró un cambio que lo mejore.',
      'not-supported': 'Esto hay que cambiarlo a mano.',
      budget: 'La búsqueda llegó a su límite.',
      time: 'Se acabó el tiempo antes de encontrar un arreglo.',
    },
    relay: 'Que Oak trace esta línea otra vez',
    relayOf: (names: string) => `Que Oak trace otra vez ${names}`,
  },
};

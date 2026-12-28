import { counted } from 'oak-format/engine/i18n/counted.js';

/** Where each datum of the file is used, and what a press on a box does with the one that is open. */
export const dataRowsEs = {
  everywhere: 'en todo el archivo',
  way: (from: string, to: string) => `de ${from} a ${to}`,
  noWay: 'aún no viaja',
  more: (first: string, rest: number) => `${first} y ${rest} más`,
  inPage: (page: string, place: string) => `${place} (${page})`,
  inPacket: (packet: string) => `en el paquete ${packet}`,
  in: (place: string) => `en ${place}`,
  unused: 'nadie lo usa',
  rows: (n: number) => counted(n, 'fila', 'filas'),
  noTable: 'nadie la usa',
  chart: 'en un gráfico',
  heat: 'en el mapa de calor',
  step: 'en una animación',
  answers: (status: number) => `responde ${status}`,
  travels: 'viaja en el paquete',
  nowhere: 'sin lugar',
  placed: {
    value: (name: string, box: string) => `${name} se ve en ${box}.`,
    table: (name: string, box: string) => `${box} muestra ${name}.`,
    endpoint: (name: string, box: string) => `${name} está en ${box}.`,
  },
  onlyBox: 'Toca una caja.',
  noTableHere: 'Ahí no se puede ver una tabla: toca una caja de un diagrama de arquitectura o una forma de tabla.',
  noEndpointHere: 'Ahí no puede ir un endpoint: toca una caja del diagrama.',
  full: (box: string, most: number) => `${box} ya tiene ${most} endpoints, que es lo máximo.`,
};

import { counted } from 'oak-format/engine/i18n/counted.js';
import type { dataRowsEs } from '../es/data-rows.js';

export const dataRowsEn: typeof dataRowsEs = {
  everywhere: 'in the whole file',
  way: (from: string, to: string) => `from ${from} to ${to}`,
  noWay: 'does not travel yet',
  more: (first: string, rest: number) => `${first} and ${rest} more`,
  inPage: (page: string, place: string) => `${place} (${page})`,
  inPacket: (packet: string) => `in the packet ${packet}`,
  in: (place: string) => `in ${place}`,
  unused: 'nothing uses it',
  rows: (n: number) => counted(n, 'row', 'rows'),
  noTable: 'nothing uses it',
  chart: 'in a chart',
  heat: 'in the heat map',
  step: 'in an animation',
  answers: (status: number) => `answers ${status}`,
  travels: 'travels in the packet',
  nowhere: 'no place',
  placed: {
    value: (name: string, box: string) => `${name} is seen in ${box}.`,
    table: (name: string, box: string) => `${box} shows ${name}.`,
    endpoint: (name: string, box: string) => `${name} is in ${box}.`,
  },
  onlyBox: 'Press a box.',
  noTableHere: 'A table cannot be seen there: press a box of an architecture diagram or a table shape.',
  noEndpointHere: 'An endpoint cannot go there: press a box of the diagram.',
  full: (box: string, most: number) => `${box} already has ${most} endpoints, the most it can have.`,
};

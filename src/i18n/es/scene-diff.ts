import { counted } from 'oak-format/engine/i18n/counted.js';

/** What a comparison says of the movement, in one line. */
export const sceneDiffEs = {
  motions: (names: readonly string[]) => `${names.length === 1 ? 'animación propia' : 'animaciones propias'} ${names.join(', ')}`,
  packets: (names: readonly string[]) => `${names.length === 1 ? 'paquete' : 'paquetes'} ${names.join(', ')}`,
  icons: (names: readonly string[]) => `${names.length === 1 ? 'ícono' : 'íconos'} ${names.join(', ')}`,
  animation: (parts: string) => `animación: ${parts}`,
  /** What a free shape is called beside the elements, the groups and the connections. */
  shape: 'forma',
  /** For a person who reads what a change does. */
  words: {
    steps: {
      added: (n: number) => counted(n, 'paso nuevo', 'pasos nuevos'),
      removed: (n: number) => counted(n, 'paso se va', 'pasos se van'),
      changed: (n: number) => counted(n, 'paso cambia', 'pasos cambian'),
    },
    packets: {
      added: (n: number) => counted(n, 'paquete de datos nuevo', 'paquetes de datos nuevos'),
      removed: (n: number) => counted(n, 'paquete de datos se va', 'paquetes de datos se van'),
      changed: (n: number) => counted(n, 'paquete de datos cambia', 'paquetes de datos cambian'),
    },
    motions: {
      added: (n: number) => counted(n, 'movimiento nuevo', 'movimientos nuevos'),
      removed: (n: number) => counted(n, 'movimiento se va', 'movimientos se van'),
      changed: (n: number) => counted(n, 'movimiento cambia', 'movimientos cambian'),
    },
    icons: {
      added: (n: number) => counted(n, 'ícono propio nuevo', 'íconos propios nuevos'),
      removed: (n: number) => counted(n, 'ícono propio se va', 'íconos propios se van'),
      changed: (n: number) => counted(n, 'ícono propio cambia', 'íconos propios cambian'),
    },
    settings: 'se reproduce de otra manera',
  },
};

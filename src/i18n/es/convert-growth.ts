export const convertGrowthEs = {
  pieces: (most: number) => `El texto forma un diagrama de más de ${most} piezas (cajas, líneas, columnas…), y aquí no caben. Divídelo en páginas o en varios diagramas.`,
  letters: 'El texto repite tantas veces un nombre o una etiqueta larga que el diagrama no cabe. Acorta ese nombre o usa menos líneas.',
  steps: 'El texto usa tantas veces sus propias definiciones (clases, constantes, etiquetas) que no se puede leer. Usa menos, o escribe los valores directamente.',
  tooDeep: (most: number) => `El diagrama supera los ${most} niveles, un elemento dentro de otro. Reduce el anidamiento.`,
};

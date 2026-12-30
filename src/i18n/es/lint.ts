export const lintEs = {
  usage: `Uso: open-arch-kit lint <archivo.oak|archivo.json|carpeta>... [opciones]

Mira el dibujo terminado y dice lo que una persona vería mal.

  --profile P          draft, standard (por defecto), presentation o strict
  --format F           text (por defecto) o json
  --themes T           light, dark, print (separados por comas)
  --widths N           anchos en píxeles donde se ve, p. ej. 930,358
  --rules R            solo estas reglas, p. ej. R02,G04
  --skip R             todas menos estas reglas
  --baseline A         lo que ya estaba en este archivo no bloquea; lo nuevo o peor, sí
  --write-baseline A   guarda lo que hay hoy en ese archivo
  --fix                arregla lo que puede y escribe el archivo
  --dry-run            con --fix: muestra el cambio y no escribe nada
  --manual-routes      con --fix: puede cambiar también las líneas puestas a mano
  --lang es|en         idioma de los mensajes

Un archivo oak-lint.json junto al diagrama, o en la carpeta actual, puede fijar profile, themes,
widths, skip, limits y exceptions: [{"rule", "subject", "reason", "until"}].

Salida: 0 pasa · 1 hay problemas que bloquean · 2 la orden o la configuración están mal · 3 algo no se pudo medir`,
  noInput: 'Falta el archivo o la carpeta.',
  badOption: (detail: string) => `Opción inválida: ${detail}`,
  badValue: (flag: string, value: string, allowed: string) => `${flag}: «${value}» no vale. Usa ${allowed}.`,
  positiveNumbers: 'números mayores que 0',
  unknownRule: (name: string) => `La regla «${name}» no existe.`,
  rulesAndSkip: 'Usa --rules o --skip, no los dos.',
  dryRunAlone: '--dry-run va junto con --fix.',
  missing: (path: string) => `No existe: ${path}`,
  notADiagram: (path: string) => `${path}: lint lee archivos .oak o .json.`,
  noDiagrams: (path: string) => `No hay diagramas en ${path}.`,
  badConfig: (path: string, detail: string) => `${path} no es válido: ${detail}`,
  badBaseline: (path: string, detail: string) => `No se pudo leer la línea base ${path}: ${detail}`,
  staleBaseline: (path: string) => `La línea base ${path} se hizo con otro perfil o con otra versión de las reglas. Créala de nuevo con --write-baseline.`,
  wroteBaseline: (path: string) => `Línea base guardada: ${path}`,
  severity: { critical: 'crítico', high: 'alto', medium: 'medio', info: 'aviso' },
  blocks: 'bloquea',
  known: 'ya estaba',
  excepted: (reason: string) => `excepción: ${reason}`,
  invalid: 'El archivo tiene errores y no se puede dibujar entero. Para verlos: open-arch-kit render <archivo>',
  pending: (rule: string, count: number, reason: string) => `sin medir ${rule} (${count}): ${reason}`,
  status: { pass: 'pasa', fail: 'no pasa', incomplete: 'incompleto' },
  summary: (status: string, files: number, total: number, blocking: number) => `${status.toUpperCase()} · archivos: ${files} · hallazgos: ${total} · bloquean: ${blocking}`,
  diffTitle: (path: string) => `Cambio propuesto en ${path} (no se escribió nada):`,
  fixed: (path: string, changed: string) => `${path} arreglado. Cambió: ${changed || '—'}`,
  manual: (path: string, count: number) => `${path}: ${count} sin tocar, porque están puestos a mano. Para que lint pueda cambiarlos, agrega --manual-routes.`,
  nothingToFix: (path: string) => `${path}: no hay un arreglo automático.`,
  left: (count: number) => `Quedan sin arreglar: ${count}`,
  needsSource: 'Pasa text (contenido .oak o JSON) o path (archivo), no los dos.',
  notEditable: 'lint lee texto .oak o JSON. Para otro formato, conviértelo antes.',
  applyNeeds: 'Para aplicar pasa path, expectedRevision y patchId: los da una llamada con mode "preview".',
  stale: 'El archivo o las opciones cambiaron desde la vista previa. Pide la vista previa otra vez.',
};

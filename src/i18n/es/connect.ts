export const connectEs = {
  usage: `Uso: open-arch-kit connect [--to URL | --local] [--agent claude|codex|cursor] [--print]

Conecta tus agentes (Claude Code, Codex, Cursor) con el editor. Abre el navegador para que lo autorices.

  --to URL     otro editor, por ejemplo http://127.0.0.1:4900
  --local      solo los archivos de este computador, sin cuenta
  --agent A    solo ese agente (por defecto, todos los instalados)
  --print      muestra la configuración para pegarla en otro programa`,
  badUrl: (url: string) => `--to no es una dirección válida: ${url}`,
  localOrTo: 'Usa --local o --to, no los dos.',
  badAgent: (list: string) => `--agent acepta: ${list}.`,
  noAgents: 'No encontré Claude Code, Codex ni Cursor en este computador. Para otro programa, repite el comando con --print.',
  noProgram: (name: string) => `No encontré el programa «${name}» en este computador.`,
  badSettings: (file: string) => `${file} no es un JSON válido; no lo cambié. Corrígelo, o repite el comando con --print.`,
  unreachable: (url: string, reason: string) => `No se pudo conectar a ${url}: ${reason}`,
  notAnEditor: (url: string) => `${url} no respondió como un editor de Oak.`,
  refused: (url: string, status: number) => `${url} no aceptó la conexión (HTTP ${status}).`,
  openPage: (page: string) => `Autoriza la conexión en tu navegador. Si no se abre, entra a:\n  ${page}`,
  code: (code: string) => `Comprueba que la página muestre este código: ${code}`,
  expired: 'La autorización venció o se canceló. Repite el comando.',
  pasteSettings: 'Agrega esto a la configuración MCP de tu programa.',
  hasToken: 'Lleva tu token: no lo compartas.',
  ready: (agent: string) => `✓ ${agent} quedó configurado.`,
  failed: (agent: string, reason: string) => `✗ ${agent} no se pudo configurar: ${reason}`,
  restart: 'Ahora reinicia tu agente.',
  page: {
    title: 'Conectar tu agente',
    asks: (agents: string, computer: string) => `Pide entrar a tu cuenta: ${agents}${computer ? `, desde el computador ${computer}` : ''}.`,
    can: 'Podrá leer, crear y editar tus diagramas. Puedes quitarle el acceso cuando quieras, en Tokens.',
    account: (name: string) => `Tu cuenta: ${name}`,
    sameCode: 'Autoriza solo si tu terminal muestra este mismo código:',
    approve: 'Autorizar',
    approving: 'Autorizando…',
    cancel: 'Cancelar',
    done: 'Autorizado',
    doneNext: 'Vuelve a tu terminal y reinicia tu agente cuando te lo pida. Ya puedes cerrar esta página.',
  },
};

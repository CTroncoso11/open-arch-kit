#!/usr/bin/env node
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { LookIssue } from 'oak-format/engine/read-diagram.js';
import { millisecondsOf, parseCliArgs } from './cli-args.js';

/** The npm package has no cloud/. */
const SERVE_HELP = `  serve                   [--port 4900] [--data carpeta] [--mode local|cloud] [--lan]
                          servidor colaborativo (varias personas a la vez; datos en ./.open-arch-kit-data,
                          o en ./.diagram-kit-data si solo existe esa);
                          --mode cloud prueba invitados y Google en local (requiere npm --prefix cloud install)
                          --lan: visible en la red y en Tailscale
`;

const HELP = `open-arch-kit

  render  <archivo...>     [--out dir] [--formats svg,png,webp,pdf,html,svg-animated,gif,webp-animated,webm,mp4]   (.json, .oak, .mmd, .d2, .dsl)
                          [--theme light|dark|print] [--background solid|transparent] [--scale 1|2|3]
                          [--motion scene|build|walkthrough|pulse] [--scenario id]
                          svg-animated/gif/webp-animated/webm/mp4: el diagrama en movimiento (mp4 necesita ffmpeg):
                          su bloque animate con sus acciones y paquetes, o los bordes en bucle de 2 s si no lo tiene
                          --motion elige qué se ve: scene (solo las acciones), build (se arma paso a paso),
                          walkthrough (la cámara sigue los pasos) o pulse (todas las conexiones laten)
                          --scenario <id>: en los formatos animados se ve ese caso (scenario) en lugar de la animación
                          html también se mueve; svg, png, webp y pdf quedan quietos, con todo a la vista
                          un documento con varias páginas (type "pages") da un svg/png/webp por página
                          (<nombre>-<página>), un html con pestañas y un pdf de varias páginas
  convert <archivo> --to json|oak|mermaid|sql [--dialect postgres|mysql|mariadb|sqlite|sqlserver] [--out archivo]
                          convierte entre formatos
  discover-db             [--url <url> | --url-env <VAR> | --sqlite <archivo>] [--out er.oak|er.json]
                          [--dialect postgres|mysql|mariadb|sqlite|sqlserver] [--schema s]... [--tables a,b] [--full]
                          [--timeout segundos]
                          lee solo los metadatos de la base (nunca los datos) y arma un diagrama ER.
                          Recomendado: --url-env lee la URL de una variable de entorno. --url queda en el
                          historial de la shell y puede exponer la contraseña; nunca se imprime sin enmascarar.
                          --full: also draw indexes, views and stored procedures, and print their details on stderr.
                          --timeout: cuánto esperar a la base en total (por defecto 15 s); súbelo si es grande o lenta.
  discover [carpeta]      [--out mapa.json|mapa.oak] [--depth modules|packages] [--max-files n] [--lang es|en]
                          dibuja la arquitectura del código (partes, dependencias, servicios)
  drift  [carpeta] --diagram mapa.json [--write] [--json] [--depth …]
                          compara el diagrama con el código; sale con 1 si hay diferencias
  live   [carpeta]        [--port 4800] [--no-open] [--lan]   panel en vivo
                          --lan: visible en la red; desde otra máquina abre el enlace "En la red" que
                          muestra la consola (lleva una clave de acceso que cambia en cada arranque)
${existsSync(new URL('../cloud', import.meta.url)) ? SERVE_HELP : ''}  link   <repo>           [--to http://localhost:4900] [--token T] [--watch] [--propose|--apply] [--only arch|classes|er] [--max-files n] [--name "Conector"]
                          crea o actualiza en el servidor los diagramas del repositorio; con --propose (por defecto
                          con --watch) deja una propuesta para aplicar o descartar en el panel
  connect                 [--to URL | --local] [--agent claude|codex|cursor] [--print]
                          conecta Claude Code, Codex y Cursor con el editor (se autoriza en el navegador)
  mcp                     inicia el servidor MCP (stdio)
  lint    <archivo|carpeta...> [--profile draft|standard|presentation|strict] [--format text|json]
                          [--baseline archivo] [--fix [--dry-run]]   más opciones con lint --help
                          revisa el dibujo terminado; sale con 0 (pasa), 1 (bloquea), 2 (orden o
                          configuración mal) o 3 (algo sin medir)

Por defecto: render → svg,png · salida en ./out`;

const HELP_FLAGS = new Set(['--help', '-h']);

async function link(argv: string[]): Promise<void> {
  const { linkUsage, parseLinkArgs, runLink } = await import('./link/index.js');
  if (argv.some((a) => HELP_FLAGS.has(a))) {
    console.log(linkUsage);
    return;
  }
  const args = parseLinkArgs(argv);
  const controller = new AbortController();
  if (args.watch) process.once('SIGINT', () => controller.abort());
  const res = await runLink({ ...args, signal: controller.signal, log: (line) => console.log(line) });
  console.log(`Listo: ${res.summary.split('\n')[0] ?? ''}`);
}

async function connect(argv: string[]): Promise<void> {
  const [{ langFrom }, { connectTexts }, { parseConnectArgs }, { connectAgents }] = await Promise.all([
    import('oak-format/engine/i18n/lang.js'),
    import('./i18n/connect.js'),
    import('./connect/args.js'),
    import('./connect/run.js'),
  ]);
  const lang = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('es') ? 'es' : 'en';
  langFrom(() => lang);
  const args = parseConnectArgs(argv);
  if (!args) console.log(connectTexts().usage);
  else if (!(await connectAgents(args))) process.exitCode = 1;
}

async function main(): Promise<void> {
  const [first, ...rest] = process.argv.slice(2);
  if (first === 'link') return link(rest);
  if (first === 'connect') return connect(rest);
  if (first === 'lint') {
    // It has its own options and exit codes.
    process.exitCode = await (await import('./lint/cli.js')).runLint(rest);
    return;
  }
  const { values, positionals } = parseCliArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      formats: { type: 'string' },
      'no-open': { type: 'boolean', default: false },
      port: { type: 'string' },
      lan: { type: 'boolean', default: false },
      data: { type: 'string' },
      mode: { type: 'string' },
      to: { type: 'string' },
      dialect: { type: 'string' },
      url: { type: 'string' },
      'url-env': { type: 'string' },
      sqlite: { type: 'string' },
      schema: { type: 'string', multiple: true },
      tables: { type: 'string' },
      full: { type: 'boolean', default: false },
      timeout: { type: 'string' },
      depth: { type: 'string' },
      'max-files': { type: 'string' },
      lang: { type: 'string' },
      theme: { type: 'string' },
      background: { type: 'string' },
      scale: { type: 'string' },
      motion: { type: 'string' },
      scenario: { type: 'string' },
      diagram: { type: 'string' },
      write: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  }, HELP);
  const [command, ...args] = positionals;
  if (values.help || !command) {
    console.log(HELP);
    return;
  }
  switch (command) {
    case 'render': {
      if (args.length === 0) throw new Error('Falta el archivo del diagrama.');
      const [{ exportDiagram, exportPages }, { lookOf, toFormats }, { readSource }, { isPagesInput }, { noticeLine, readDiagram, readPages }, { nameFrom }] = await Promise.all([
        import('./api.js'),
        import('./cli-options.js'),
        import('./read-source.js'),
        import('./pages.js'),
        import('oak-format/engine/read-diagram.js'),
        import('oak-format/engine/names.js'),
      ]);
      // That a drawing is very big is not of its file: who reads what this writes does not get it in between.
      const tellNotices = (notices: readonly LookIssue[]): void => {
        for (const notice of notices) (notice.isSize ? console.error : console.log)(`  · aviso: ${noticeLine(notice)}`);
      };
      const formats = toFormats(values.formats);
      const look = lookOf(values);
      for (const file of args) {
        const src = readSource(file);
        if (isPagesInput(src.data)) {
          const { notices } = src.check(readPages);
          const res = await exportPages(src.data, dirname(resolve(file)), values.out ?? 'out', nameFrom(file), formats, look).catch((err: unknown) => {
            throw src.fail(err);
          });
          const written = [...res.pages.flatMap((p) => Object.values(p.files)), ...Object.values(res.files)];
          console.log(`${file} → ${res.pages.length} páginas: ${written.join(', ')}`);
          tellNotices(notices);
          for (const page of res.pages) for (const warning of page.warnings) console.log(`  · aviso: ${page.name}: ${warning}`);
          continue;
        }
        const { notices } = src.check(readDiagram);
        const res = await exportDiagram(src.data, values.out ?? 'out', nameFrom(file), formats, look);
        console.log(`${file} → ${Object.values(res.files).join(', ')}  (${res.width}×${res.height})`);
        tellNotices(notices);
        for (const warning of res.warnings) console.log(`  · aviso: ${warning}`);
        for (const loss of src.losses) console.log(`  · no se pudo llevar: ${loss}`);
      }
      return;
    }
    case 'convert': {
      const [file] = args;
      const [{ convertTo }, { ConvertTargetSchema }, { readSource }, { DEFAULT_SQL_DIALECT, SQL_DIALECTS, SqlDialectSchema }] = await Promise.all([
        import('./convert-to.js'),
        import('./cli-options.js'),
        import('./read-source.js'),
        import('./convert/to-sql/dialects.js'),
      ]);
      const usage = 'Uso: convert <archivo> --to json|oak|mermaid|sql [--dialect postgres|mysql|mariadb|sqlite|sqlserver] [--out archivo]';
      const to = ConvertTargetSchema.safeParse(values.to);
      if (!file || !to.success) throw new Error(usage);
      const dialect = values.dialect === undefined ? { success: true as const, data: DEFAULT_SQL_DIALECT } : SqlDialectSchema.safeParse(values.dialect);
      if (!dialect.success) throw new Error(`Dialecto SQL desconocido: ${values.dialect}. Usa ${SQL_DIALECTS.join(', ')}.`);
      const src = readSource(file);
      const out = convertTo(src.data, to.data, src.check, { dialect: dialect.data });
      const target = values.out;
      if (target) writeFileSync(target, out.text, 'utf8');
      else process.stdout.write(out.text);
      for (const loss of [...src.losses, ...out.losses]) console.error(`· no se pudo llevar: ${loss}`);
      if (target) console.error(`${file} → ${target}`);
      return;
    }
    case 'discover-db': {
      const [{ introspectDatabase }, { dbSourceOf }, { catalogReport, databaseName, diagramText, introspectionSummary, sourceLabel }, { foundFormat }] = await Promise.all([
        import('./db-introspect.js'),
        import('./cli-options.js'),
        import('./discover/describe-db.js'),
        import('./write-source.js'),
      ]);
      const src = dbSourceOf(values);
      const timeoutMs = millisecondsOf(values.timeout);
      const res = await introspectDatabase(src, { name: databaseName(src), timeoutMs });
      const text = diagramText(res.diagram, foundFormat(values.out));
      console.error(`${sourceLabel(src)} · ${introspectionSummary(res)}`);
      for (const warning of res.warnings) console.error(`  · ${warning}`);
      if (src.full) console.error(catalogReport(res.catalog));
      if (values.out) {
        writeFileSync(values.out, text, 'utf8');
        console.error(`→ ${values.out}`);
      } else {
        process.stdout.write(text);
      }
      return;
    }
    case 'discover': {
      const [{ mapRepo }, { langOf, scanOf }] = await Promise.all([import('./map.js'), import('./cli-options.js')]);
      const scan = scanOf(values);
      const res = await mapRepo(args[0] ?? '.', { ...scan, lang: langOf(values), ...(values.out ? { outPath: values.out } : {}) });
      if (!values.out) process.stdout.write(res.text);
      console.error(res.summary);
      const { used, available } = res.discovery.cores;
      console.error(`Núcleos: ${used} de ${available}.`);
      if (values.out) console.error(`→ ${values.out}  (dibújalo con: render ${values.out})`);
      return;
    }
    case 'drift': {
      if (!values.diagram) throw new Error('Uso: drift [carpeta] --diagram mapa.json [--write] [--json]');
      const [{ checkDrift }, { scanOf }] = await Promise.all([import('./map.js'), import('./cli-options.js')]);
      const scan = scanOf(values);
      const res = await checkDrift(args[0] ?? '.', values.diagram, { ...scan, write: values.write });
      if (values.json) {
        console.log(JSON.stringify(res.report, null, 2));
        for (const warning of res.warnings) console.error(warning);
      } else console.log(res.summary);
      if (res.updated) console.log(`Diagrama actualizado: ${res.updated}`);
      else if (!res.report.clean) process.exitCode = 1;
      return;
    }
    case 'live': {
      const [{ startLive }, { openUrl }, { PortSchema }] = await Promise.all([import('./live.js'), import('./net.js'), import('./serve.js')]);
      const live = await startLive({
        dir: args[0] ?? '.',
        port: values.port === undefined ? undefined : PortSchema.parse(values.port),
        host: values.lan ? '0.0.0.0' : undefined,
      });
      const lan = live.lanUrls.map((u) => `\nEn la red: ${u}`).join('');
      console.log(`Panel en vivo: ${live.url}${lan}\nVigilando: ${live.dir}\nCtrl+C para salir.`);
      if (!values['no-open']) openUrl(live.url);
      await new Promise<never>(() => undefined);
      return;
    }
    case 'serve': {
      const { serveCloud } = await import('./serve.js');
      process.exitCode = await serveCloud({ port: values.port, data: values.data, mode: values.mode, lan: values.lan });
      return;
    }
    case 'mcp': {
      await import('./mcp.js');
      return;
    }
    default:
      throw new Error(`Comando desconocido: ${command}\n\n${HELP}`);
  }
}

main()
  .catch(async (err: unknown) => {
    console.error((await import('oak-format/engine/names.js')).formatError(err));
    process.exitCode = 1;
  })
  .finally(async () => {
    // The only command that starts the shared browser and ends.
    if (process.argv[2] === 'render') await (await import('./browser.js')).closeBrowser();
  });

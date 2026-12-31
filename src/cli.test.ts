import { existsSync } from 'node:fs';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MINI_REPO, MINI_REPO_WEB, SAMPLES, buildDist, makeWorkspace, removeWorkspace, runNode, type RunResult } from './integration-helpers.js';
import { loadSource } from './source.js';

const buildError = await buildDist();
if (buildError) console.warn(`cli.test skipped: ${buildError}`);

const PAGES = JSON.stringify({ type: 'pages', title: 'Doc', pages: [{ id: 'a', name: 'A', diagram: { file: 'mini.oak' } }, { id: 'b', name: 'B', diagram: { file: 'chart.json' } }] });
const BROKEN_PAGES = JSON.stringify({ type: 'pages', pages: [{ id: 'a', name: 'A', diagram: { file: 'broken.oak' } }] });
const ER_SHOP = JSON.stringify({
  type: 'er',
  title: 'Tienda CLI',
  entities: [
    { id: 'CLIENTE', columns: [{ name: 'id', type: 'uuid', key: 'pk' }] },
    { id: 'PEDIDO', columns: [{ name: 'id', type: 'int', key: 'pk' }, { name: 'cliente_id', type: 'uuid', key: 'fk' }] },
  ],
  relations: [{ from: 'CLIENTE', to: 'PEDIDO', fromCard: 'one', toCard: 'zero-many' }],
});

let dir = '';
const cli = (...args: string[]): Promise<RunResult> => runNode('dist/cli.js', args, dir);

beforeAll(async () => {
  dir = await makeWorkspace(['flow', 'chart'], {
    'mini.oak': SAMPLES.flowOak,
    'mini.mmd': SAMPLES.flowMmd,
    'lossy.mmd': SAMPLES.lossyMmd,
    'broken.oak': SAMPLES.brokenOak,
    'schema.json': SAMPLES.invalidSchemaJson,
    'shop.json': ER_SHOP,
    'doc.json': PAGES,
    'doc-rota.json': BROKEN_PAGES,
    ...MINI_REPO,
  });
});

afterAll(() => removeWorkspace(dir));

describe.skipIf(buildError !== undefined).concurrent('open-arch-kit CLI', () => {
  it.each([['--help'], ['-h'], []])('prints help for %j', async (...args) => {
    const res = await cli(...args);
    expect(res.code).toBe(0);
    for (const command of ['render', 'convert', 'discover', 'drift', 'live', 'mcp']) expect(res.stdout).toMatch(new RegExp(`^\\s+${command}\\b`, 'm'));
    expect(res.stdout.split('\n')[0]).toBe('open-arch-kit');
    expect(res.stdout).toContain('./.open-arch-kit-data');
  });

  it('exits 1 with the help for an unknown command', async () => {
    const res = await cli('frobnicate');
    expect(res.code).toBe(1);
    expect(res.stderr).toContain('Comando desconocido: frobnicate');
    expect(res.stderr).toContain('convert <archivo>');
  });

  it('explains a bad --port and an unknown option in Spanish', async () => {
    const port = await cli('live', '.', '--port', 'abc', '--no-open');
    expect(port.code).toBe(1);
    expect(port.stderr).toContain('--port debe ser un número.');
    expect(port.stderr).not.toContain('(raíz)');
    const unknown = await cli('render', 'flow.json', '--bogus');
    expect(unknown.code).toBe(1);
    expect(unknown.stderr).toContain('Opción desconocida: --bogus');
  });

  describe('render', () => {
    it('draws a very big diagram, and says it on stderr alone', async () => {
      const values = Array.from({ length: 201 }, (_, i) => i % 9);
      const chart = { type: 'chart', kind: 'bar', categories: values.map((_, i) => `C${i}`), series: values.slice(1).map((_, i) => ({ name: `S${i}`, values })) };
      await writeFile(join(dir, 'giant.json'), JSON.stringify(chart));
      const res = await cli('render', 'giant.json', '--out', 'giant', '--formats', 'svg');
      expect(res.code).toBe(0);
      expect(res.stderr).toContain('40.200');
      expect(res.stdout).not.toContain('40.200');
      expect((await stat(join(dir, 'giant', 'giant.svg'))).size).toBeGreaterThan(1_000_000);
    });

    it.each([
      ['flow.json', 'flow'],
      ['mini.oak', 'mini'],
      ['mini.mmd', 'mini'],
    ])('renders %s into --out with its size', async (file, name) => {
      const out = `out-${file.replace('.', '-')}`;
      const res = await cli('render', file, '--out', out, '--formats', 'svg,html');
      expect(res.code).toBe(0);
      expect(res.stdout).toMatch(new RegExp(`^${file.replace('.', '\\.')} → .+  \\(\\d+(\\.\\d+)?×\\d+(\\.\\d+)?\\)$`, 'm'));
      for (const ext of ['svg', 'html']) expect((await stat(join(dir, out, `${name}.${ext}`))).size).toBeGreaterThan(0);
      expect(await readFile(join(dir, out, `${name}.svg`), 'utf8')).toMatch(/^<svg/);
    });

    it('renders several files in one call', async () => {
      const res = await cli('render', 'flow.json', 'chart.json', '--out', 'multi', '--formats', 'svg');
      expect(res.code).toBe(0);
      expect(existsSync(join(dir, 'multi', 'flow.svg'))).toBe(true);
      expect(existsSync(join(dir, 'multi', 'chart.svg'))).toBe(true);
    });

    it('renders PNG by default', async () => {
      const res = await cli('render', 'chart.json', '--out', 'png');
      expect(res.code).toBe(0);
      const png = await readFile(join(dir, 'png', 'chart.png'));
      expect(png.subarray(0, 4).toString('hex')).toBe('89504e47');
    });

    it('lists what a lossy Mermaid file could not carry over', async () => {
      const res = await cli('render', 'lossy.mmd', '--out', 'lossy', '--formats', 'svg');
      expect(res.code).toBe(0);
      expect(res.stdout).toMatch(/^ {2}· no se pudo llevar: .+/m);
    });

    it.each([
      ['broken.oak', /broken\.oak:2:5 /],
      ['schema.json', /schema\.json:3:\d+ /],
    ])('exits 1 with file:line:col diagnostics for %s', async (file, pattern) => {
      const res = await cli('render', file, '--out', 'bad', '--formats', 'svg');
      expect(res.code).toBe(1);
      expect(res.stderr).toMatch(pattern);
      expect(existsSync(join(dir, 'bad'))).toBe(false);
    });

    it('renders a pages document: svg per page and one html', async () => {
      const res = await cli('render', 'doc.json', '--out', 'pages', '--formats', 'svg,html');
      expect(res.code).toBe(0);
      expect(res.stdout).toMatch(/^doc\.json → 2 páginas: /m);
      for (const f of ['doc-a.svg', 'doc-b.svg', 'doc.html']) expect(existsSync(join(dir, 'pages', f))).toBe(true);
    });

    it('names the referenced file when a page fails', async () => {
      const res = await cli('render', 'doc-rota.json', '--out', 'pages-bad', '--formats', 'svg');
      expect(res.code).toBe(1);
      expect(res.stderr).toMatch(/broken\.oak:2:5 /);
    });

    it('exits 1 for an unknown output format', async () => {
      const res = await cli('render', 'flow.json', '--formats', 'bmp');
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Formato desconocido: bmp');
    });

    it('--motion walkthrough writes an animated SVG with the camera', async () => {
      const res = await cli('render', 'flow.json', '--out', 'motion', '--formats', 'svg-animated', '--motion', 'walkthrough');
      expect(res.code).toBe(0);
      const svg = await readFile(join(dir, 'motion', 'flow.animated.svg'), 'utf8');
      expect(svg).toContain('class="oak-cam"');
      expect(svg).toContain('class="oak-march"');
    });

    it('--scenario plays one case, and says which ones there are when it is another', async () => {
      const head = 'flow right format 3\npacket pedido\na "A"\nb "B"\na -> b\nb -> a\n';
      await writeFile(join(dir, 'cases.oak'), `${head}scenario ok "Todo bien"\n  step : "Va"\n    send pedido a -> b\nscenario mal "Falla"\n  step : "Vuelve"\n    send pedido b -> a\n`);
      const render = (id: string) => cli('render', 'cases.oak', '--out', id, '--formats', 'svg-animated', '--scenario', id);
      const drawn = await Promise.all(
        ['ok', 'mal'].map(async (id) => {
          const res = await render(id);
          expect(res.code, res.stderr).toBe(0);
          return readFile(join(dir, id, 'cases.animated.svg'), 'utf8');
        }),
      );
      expect(drawn[0]).not.toBe(drawn[1]);
      const other = await render('otro');
      expect(other.code).toBe(1);
      expect(other.stderr).toContain('ok, mal');
    });

    it('--motion scene plays the actions of the steps', async () => {
      await writeFile(join(dir, 'scene.oak'), 'flow right format 2\npacket pedido\na "A"\nb "B"\na -> b\nanimate scene\n  step : "Sale"\n    send pedido a -> b\n');
      const res = await cli('render', 'scene.oak', '--out', 'motion', '--formats', 'svg-animated', '--motion', 'scene');
      expect(res.code, res.stderr).toBe(0);
      expect(await readFile(join(dir, 'motion', 'scene.animated.svg'), 'utf8')).toContain('@keyframes oakm-');
    });

    it('exits 1 for an unknown --motion preset', async () => {
      const res = await cli('render', 'flow.json', '--formats', 'svg-animated', '--motion', 'wobble');
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Movimiento desconocido: wobble. Usa build, walkthrough, pulse, scene.');
    });

    it('documents --motion in the help', async () => {
      expect((await cli('--help')).stdout).toContain('--motion scene|build|walkthrough|pulse');
    });

    it('exits 1 without a file', async () => {
      expect((await cli('render')).code).toBe(1);
    });
  });

  describe('convert', () => {
    it('writes .oak to stdout', async () => {
      const res = await cli('convert', 'flow.json', '--to', 'oak');
      expect(res.code).toBe(0);
      expect(res.stdout).toMatch(/^flow\b/);
      expect(loadSource(res.stdout, 'oak').errors).toEqual([]);
    });

    it('writes JSON to stdout', async () => {
      const res = await cli('convert', 'mini.oak', '--to', 'json');
      expect(res.code).toBe(0);
      expect(z.object({ type: z.literal('flow'), title: z.literal('Mini') }).safeParse(JSON.parse(res.stdout)).success).toBe(true);
    });

    it('writes Mermaid to stdout', async () => {
      const res = await cli('convert', 'mini.oak', '--to', 'mermaid');
      expect(res.code).toBe(0);
      expect(res.stdout).toMatch(/^flowchart \w+$/m);
    });

    it('writes SQL for an ER diagram with --dialect', async () => {
      const res = await cli('convert', 'shop.json', '--to', 'sql', '--dialect', 'mysql');
      expect(res.code).toBe(0);
      expect(res.stdout).toContain('-- Generado por Oak · MySQL · Tienda CLI');
      expect(res.stdout).toContain('CREATE TABLE `CLIENTE`');
      expect(res.stdout).toContain('CONSTRAINT `fk_PEDIDO_CLIENTE` FOREIGN KEY (`cliente_id`) REFERENCES `CLIENTE` (`id`)');
    });

    it('defaults SQL to postgres and writes --out', async () => {
      const res = await cli('convert', 'shop.json', '--to', 'sql', '--out', 'schema.sql');
      expect(res.code).toBe(0);
      expect(res.stdout).toBe('');
      expect(res.stderr).toContain('shop.json → schema.sql');
      const sql = await readFile(join(dir, 'schema.sql'), 'utf8');
      expect(sql).toContain('-- Generado por Oak · PostgreSQL · Tienda CLI');
      expect(sql).toContain('CREATE TABLE "CLIENTE"');
    });

    it('refuses non-ER diagrams to SQL', async () => {
      const res = await cli('convert', 'flow.json', '--to', 'sql');
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Solo los diagramas entidad-relación (er) se pueden convertir a SQL.');
    });

    it('exits 1 for an unknown SQL dialect', async () => {
      const res = await cli('convert', 'shop.json', '--to', 'sql', '--dialect', 'oracle');
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Dialecto SQL desconocido: oracle');
    });

    it('documents SQL and --dialect in the help', async () => {
      expect((await cli('--help')).stdout).toContain('convert <archivo> --to json|oak|mermaid|sql [--dialect postgres|mysql|mariadb|sqlite|sqlserver] [--out archivo]');
    });

    it('reports losses on stderr', async () => {
      const res = await cli('convert', 'lossy.mmd', '--to', 'oak');
      expect(res.code).toBe(0);
      expect(res.stdout).toMatch(/^flow\b/);
      expect(res.stderr).toMatch(/^· no se pudo llevar: .+/m);
    });

    it('writes to the --out file', async () => {
      const res = await cli('convert', 'flow.json', '--to', 'oak', '--out', 'flow.oak');
      expect(res.code).toBe(0);
      expect(res.stdout).toBe('');
      expect(res.stderr).toContain('flow.json → flow.oak');
      expect(await readFile(join(dir, 'flow.oak'), 'utf8')).toMatch(/^flow\b/);
    });

    it('writes to a file literally named "out"', async () => {
      const res = await cli('convert', 'flow.json', '--to', 'oak', '--out', 'out');
      expect(res.stdout).toBe('');
      expect(existsSync(join(dir, 'out'))).toBe(true);
    });

    it.each([
      ['without --to', ['convert', 'flow.json']],
      ['with an unknown --to', ['convert', 'flow.json', '--to', 'd2']],
      ['without a file', ['convert', '--to', 'oak']],
    ])('exits 1 with usage %s', async (_label, args) => {
      const res = await cli(...args);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Uso: convert <archivo> --to json|oak|mermaid');
    });

    it('exits 1 with diagnostics for an invalid spec', async () => {
      const res = await cli('convert', 'schema.json', '--to', 'mermaid');
      expect(res.code).toBe(1);
      expect(res.stderr).toMatch(/schema\.json:3:\d+ /);
    });
  });

  describe('discover-db', () => {
    const createDb = (name: string): void => {
      const db = new DatabaseSync(join(dir, name));
      try {
        db.exec(`
          PRAGMA foreign_keys = ON;
          CREATE TABLE clientes (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL);
          CREATE TABLE pedidos (
            id INTEGER PRIMARY KEY,
            cliente_id INTEGER NOT NULL,
            FOREIGN KEY (cliente_id) REFERENCES clientes (id)
          );
          CREATE TABLE productos (id INTEGER PRIMARY KEY, nombre TEXT NOT NULL);
          CREATE TABLE cliente_productos (
            cliente_id INTEGER NOT NULL,
            producto_id INTEGER NOT NULL,
            PRIMARY KEY (cliente_id, producto_id),
            FOREIGN KEY (cliente_id) REFERENCES clientes (id),
            FOREIGN KEY (producto_id) REFERENCES productos (id)
          );
        `);
      } finally {
        db.close();
      }
    };

    beforeAll(() => createDb('db-cli.db'));

    it('writes the ER JSON to --out with the masked source, counts and warnings on stderr', async () => {
      const res = await cli('discover-db', '--sqlite', 'db-cli.db', '--out', 'er-cli.json');
      expect(res.code, res.stderr).toBe(0);
      expect(res.stdout).toBe('');
      expect(res.stderr).toContain('sqlite:db-cli.db');
      expect(res.stderr).toContain('3 tablas');
      expect(res.stderr).toContain('2 relaciones');
      expect(res.stderr).toContain('se plegó');
      expect(res.stderr).toContain('→ er-cli.json');
      const spec = z.object({
        type: z.literal('er'),
        title: z.string(),
        entities: z.array(z.object({ id: z.string() })),
        relations: z.array(z.object({ from: z.string(), to: z.string() })),
      }).parse(JSON.parse(await readFile(join(dir, 'er-cli.json'), 'utf8')));
      expect(spec.title).toBe('db-cli · datos');
      expect(spec.entities.map((entity) => entity.id)).toEqual(['clientes', 'pedidos', 'productos']);
      expect(spec.relations).toHaveLength(2);
    });

    it('writes .oak when --out ends in .oak', async () => {
      const res = await cli('discover-db', '--sqlite', 'db-cli.db', '--out', 'er-cli.oak');
      expect(res.code, res.stderr).toBe(0);
      expect(await readFile(join(dir, 'er-cli.oak'), 'utf8')).toMatch(/^er\n[\s\S]*^entity clientes/m);
    });

    it('prints the ER JSON to stdout and the summary to stderr without --out', async () => {
      const res = await cli('discover-db', '--sqlite', 'db-cli.db');
      expect(res.code, res.stderr).toBe(0);
      expect(z.object({ type: z.literal('er') }).safeParse(JSON.parse(res.stdout)).success).toBe(true);
      expect(res.stderr).toContain('3 tablas');
      expect(res.stderr).toContain('2 relaciones');
    });

    it('takes the time limit from --timeout', async () => {
      expect((await cli('discover-db', '--sqlite', 'db-cli.db', '--timeout', '60')).code).toBe(0);
      const wrong = await cli('discover-db', '--sqlite', 'db-cli.db', '--timeout', 'soon');
      expect(wrong.code).toBe(1);
      expect(wrong.stderr).toContain('--timeout debe ser un número de segundos');
    });

    it('filters tables and schemas from the CLI options', async () => {
      const res = await cli('discover-db', '--sqlite', 'db-cli.db', '--tables', 'clientes');
      expect(res.code, res.stderr).toBe(0);
      const spec = z.object({ entities: z.array(z.object({ id: z.string() })) }).parse(JSON.parse(res.stdout));
      expect(spec.entities.map((entity) => entity.id)).toEqual(['clientes']);
      expect(res.stderr).toContain('1 tabla');
    });

    it('adds the details report on stderr with --full and keeps stdout as the diagram', async () => {
      const plain = await cli('discover-db', '--sqlite', 'db-cli.db');
      expect(plain.stderr).not.toContain('Details of the SQLite database.');
      const res = await cli('discover-db', '--sqlite', 'db-cli.db', '--full');
      expect(res.code, res.stderr).toBe(0);
      expect(res.stderr).toContain('Details of the SQLite database.');
      expect(res.stderr).toContain('0 procedimientos');
      expect(res.stdout).not.toContain('Details of');
      expect(z.object({ type: z.literal('er') }).safeParse(JSON.parse(res.stdout)).success).toBe(true);
    });

    it('exits 1 for a missing source or an unknown dialect', async () => {
      const missing = await cli('discover-db');
      expect(missing.code).toBe(1);
      expect(missing.stderr).toContain('Indica una fuente');
      const dialect = await cli('discover-db', '--sqlite', 'db-cli.db', '--dialect', 'oracle');
      expect(dialect.code).toBe(1);
      expect(dialect.stderr).toContain('Dialecto SQL desconocido: oracle');
    });

    it('never leaks the password of --url in errors', async () => {
      const res = await cli('discover-db', '--url', 'postgres://usuario:Secreto-cli@127.0.0.1:1/db');
      expect(res.code).toBe(1);
      expect(res.stderr).not.toContain('Secreto-cli');
    });

    it('documents discover-db and warns about --url staying in the shell history', async () => {
      const help = (await cli('--help')).stdout;
      expect(help).toMatch(/^\s+discover-db\b/m);
      expect(help).toContain('--url-env');
      expect(help).toContain('historial');
      expect(help).toContain('contraseña');
    });
  });

  // One of them changes the repository that the others read.
  describe('discover and drift', { concurrent: false }, () => {
    const sources = (text: string): string[] => {
      const found: string[] = [];
      const walk = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === 'object') {
          for (const [key, inner] of Object.entries(value)) {
            if (key === 'source' && typeof inner === 'string') found.push(inner);
            else walk(inner);
          }
        }
      };
      walk(JSON.parse(text));
      return found;
    };

    it('writes the map of a repository to --out', async () => {
      const res = await cli('discover', 'repo', '--out', 'map.json');
      expect(res.code, res.stderr).toBe(0);
      expect(res.stderr).toContain('map.json');
      const text = await readFile(join(dir, 'map.json'), 'utf8');
      expect(JSON.parse(text)).toMatchObject({ type: 'architecture' });
      expect(sources(text)).toEqual(expect.arrayContaining(['src/api', 'src/db', 'dep:postgres']));
      expect(text).toMatch(/"src\/db\/client\.ts:1"/);
    });

    it('prints JSON to stdout and the summary to stderr without --out', async () => {
      const res = await cli('discover', 'repo');
      expect(res.code, res.stderr).toBe(0);
      expect(JSON.parse(res.stdout)).toMatchObject({ type: 'architecture' });
      expect(res.stderr.length).toBeGreaterThan(0);
    });

    it('writes .oak when --out ends in .oak', async () => {
      const res = await cli('discover', 'repo', '--out', 'map.oak');
      expect(res.code, res.stderr).toBe(0);
      const text = await readFile(join(dir, 'map.oak'), 'utf8');
      expect(loadSource(text, 'oak').errors).toEqual([]);
      expect(text).toMatch(/^architecture\b/);
    });

    it('finds no drift right after discover, then reports and fixes a new module', async () => {
      await cli('discover', 'repo', '--out', 'drift.json');
      expect((await cli('drift', 'repo', '--diagram', 'drift.json')).code).toBe(0);

      await mkdir(dirname(join(dir, MINI_REPO_WEB.path)), { recursive: true });
      await writeFile(join(dir, MINI_REPO_WEB.path), MINI_REPO_WEB.text, 'utf8');
      const drift = await cli('drift', 'repo', '--diagram', 'drift.json');
      expect(drift.code).toBe(1);
      expect(drift.stdout).toContain('src/web');

      const json = await cli('drift', 'repo', '--diagram', 'drift.json', '--json');
      expect(z.object({ clean: z.boolean(), missing: z.array(z.object({ source: z.string() })) }).parse(JSON.parse(json.stdout))).toMatchObject({
        clean: false,
        missing: [{ source: 'src/web' }],
      });

      const write = await cli('drift', 'repo', '--diagram', 'drift.json', '--write');
      expect(write.code, write.stderr).toBe(0);
      expect(write.stdout).toContain('drift.json');
      expect(sources(await readFile(join(dir, 'drift.json'), 'utf8'))).toContain('src/web');
      expect((await cli('drift', 'repo', '--diagram', 'drift.json')).code).toBe(0);
    });

    it('exits 1 without --diagram', async () => {
      const res = await cli('drift', 'repo');
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('--diagram');
    });

    it('exits 1 when the diagram is not an architecture diagram', async () => {
      const res = await cli('drift', 'repo', '--diagram', 'flow.json');
      expect(res.code).toBe(1);
      expect(res.stderr).toMatch(/flow\.json/);
    });
  });
});

import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { classDiagramsOfFiles, readClasses, type ClassDiagram } from './classes.js';
import { readRepo } from './walk.js';
import type { ClassInput } from '../convert/shared.js';

const extractClasses = async (dir: string, opts?: Parameters<typeof classDiagramsOfFiles>[1]): Promise<ClassDiagram[]> => classDiagramsOfFiles((await readRepo(dir)).files, opts);
const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));
/** Outside src/ so neither tsc nor discovering this repository reads them as code. */
const FIXTURES = here('../../test/fixtures/classes');

const only = (diagrams: ClassDiagram[]): ClassInput => {
  expect(diagrams).toHaveLength(1);
  const spec = diagrams[0]?.spec;
  if (!spec) throw new Error('sin diagrama');
  return spec;
};
const cls = (spec: ClassInput, id: string) => spec.classes.find((c) => c.id === id);
const rel = (spec: ClassInput): string[] => (spec.relations ?? []).map((r) => `${r.from} ${r.kind} ${r.to}${r.toCard ? ` ${r.toCard}` : ''}`);

describe('class extractor', () => {
  it('reads TypeScript classes, interfaces and enums with members and relations', async () => {
    const spec = only(await extractClasses(`${FIXTURES}/ts`, { name: 'tienda' }));
    expect(spec.title).toBe('tienda · clases');
    expect(cls(spec, 'Price')).toEqual({
      id: 'Price',
      stereotype: 'abstract',
      attributes: ['# amount: number', '- currency: Currency', '+ count$', '- product: Product'],
      methods: ['+ calculate(): number*', '+ isValidOn(date: Date): boolean'],
    });
    expect(cls(spec, 'PriceRule')).toMatchObject({ stereotype: 'interface', attributes: ['+ name: string'], methods: ['+ apply(amount: number): number'] });
    expect(cls(spec, 'Currency')).toMatchObject({ stereotype: 'enum', attributes: ['CLP', 'PEN'] });
    expect(cls(spec, 'ListPrice')?.methods).toContain('+ of(base: Price, rule: PriceRule): ListPrice$');
    expect(cls(spec, 'SqlPriceRepository')?.methods).toContain('- log(message: string, product: Product): void');
    expect(rel(spec)).toEqual([
      'ListPrice inheritance Price',
      'ListPrice implementation PriceRule',
      'Price association Currency',
      'Price association Product',
      'SqlPriceRepository composition ListPrice *',
      'SqlPriceRepository implementation PriceRepository',
      'SqlPriceRepository composition Product *',
    ]);
    expect(spec.namespaces?.map((n) => [n.title, n.classes])).toEqual([
      ['domain', ['Currency', 'PriceRule', 'Price', 'ListPrice', 'Product']],
      ['infra', ['PriceRepository', 'SqlPriceRepository']],
    ]);
  });

  it('reads Python, Java and C# classes', async () => {
    const spec = only(await extractClasses(FIXTURES, { maxClasses: 100 }));
    expect(cls(spec, 'Order')).toEqual({
      id: 'Order',
      attributes: ['+ total: float', '+ customer: Customer', '# _status: Status', '- __secret'],
      methods: ['+ close(): bool', '+ build(customer: Customer): Order$'],
    });
    expect(cls(spec, 'Customer')?.attributes).toEqual(['+ name: str']);
    expect(cls(spec, 'Repository')).toMatchObject({ stereotype: 'abstract', methods: ['+ save(order: Order): None*'] });
    expect(cls(spec, 'Status')).toMatchObject({ stereotype: 'enum', attributes: ['ACTIVE', 'CLOSED'] });
    expect(cls(spec, 'Shop')).toEqual({
      id: 'Shop',
      attributes: ['- items: List<Item>', '# name: String', '+ COUNT: int$'],
      methods: ['+ find(sku: String, qty: int): Item', '- reset(): void$'],
    });
    expect(cls(spec, 'Store')?.methods).toEqual(['+ open(): void*']);
    expect(cls(spec, 'Cart')).toEqual({
      id: 'Cart',
      attributes: ['- lines: List<CartLine>', '+ State: CartState'],
      methods: ['+ Find(id: string): Cart', '+ Empty(): Cart$', '~ Add(line: CartLine, qty: int): void'],
    });
    expect(rel(spec)).toEqual(
      expect.arrayContaining([
        'SqlRepository inheritance Repository',
        'SqlRepository dependency Order',
        'Order association Customer',
        'Shop inheritance Store',
        'Shop implementation Openable',
        'Shop implementation Closeable',
        'Shop composition Item *',
        'Cart inheritance Entity',
        'Cart implementation ICartRepository',
        'Cart composition CartLine *',
        'Cart association CartState',
      ]),
    );
    expect(() => parseDiagram(spec)).not.toThrow();
  });

  it('splits into one diagram per top module above maxClasses', async () => {
    const diagrams = await extractClasses(FIXTURES, { name: 'fx', maxClasses: 10 });
    expect(diagrams.map((d) => [d.module, d.spec.classes.length, d.spec.title])).toEqual([
      ['cs', 5, 'fx · clases · cs'],
      ['java', 6, 'fx · clases · java'],
      ['py', 5, 'fx · clases · py'],
      ['ts', 7, 'fx · clases · ts'],
    ]);
    for (const d of diagrams) {
      const ids = new Set(d.spec.classes.map((c) => c.id));
      expect((d.spec.relations ?? []).every((r) => ids.has(r.from) && ids.has(r.to))).toBe(true);
      expect(() => parseDiagram(d.spec)).not.toThrow();
    }
  });

  it('gives classes that share a name ids qualified by folder', async () => {
    const files = [
      { path: 'a/item.ts', content: 'export class Item {}\nexport class Box { items: Item[] = []; }' },
      { path: 'b/item.ts', content: 'export class Item { name = ""; }' },
      { path: 'b/item.test.ts', content: 'class Ignored {}' },
    ];
    const spec = only(await classDiagramsOfFiles(files));
    expect(spec.classes.map((c) => [c.id, c.label])).toEqual([
      ['a.Item', 'Item'],
      ['Box', undefined],
      ['b.Item', 'Item'],
    ]);
    expect(rel(spec)).toEqual(['Box composition a.Item *']);
  });

  it('joins the parts of a C# partial class into one, and nothing else', async () => {
    const files = [
      { path: 'shop/Shop.csproj', content: '<Project />' },
      { path: 'shop/Order.cs', content: 'namespace Shop;\npublic abstract partial class Order : Entity {\n  public Item First { get; set; }\n  partial void Changed(int by);\n  public void Pay() {}\n}' },
      { path: 'shop/Order.Rules.cs', content: 'namespace Shop {\n  partial class Order : IRule {\n    public Client Owner { get; set; }\n    partial void Changed(int by) {}\n    public void Pay(int cents) {}\n  }\n}' },
      { path: 'shop/Parts.cs', content: 'namespace Shop;\npublic class Entity {}\npublic interface IRule {}\npublic class Item {}\npublic class Client {}' },
      // Other classes with the same name: type parameters, namespace, containing type, project.
      { path: 'shop/Others.cs', content: 'namespace Shop {\n  partial class Order<T> { }\n  class Outer { partial class Order { } }\n}\nnamespace Shop.Old {\n  partial class Order { }\n}' },
      { path: 'admin/Admin.csproj', content: '<Project />' },
      { path: 'admin/Order.cs', content: 'namespace Shop;\npartial class Order { public int Admin; }' },
    ];
    const classes = await readClasses(files);
    const orders = classes.filter((c) => c.name === 'Order');
    expect(orders.map((c) => [c.file, c.line])).toEqual([['admin/Order.cs', 2], ['shop/Order.Rules.cs', 2], ['shop/Others.cs', 2], ['shop/Others.cs', 3], ['shop/Others.cs', 6]]);
    const order = orders[1];
    expect(order).toMatchObject({ isAbstract: true, bases: ['IRule', 'Entity'] });
    expect(order?.fields.map((f) => f.name)).toEqual(['Owner', 'First']);
    expect(order?.methods.map((m) => `${m.name}/${m.params.length}`)).toEqual(['Changed/1', 'Pay/1', 'Pay/0']);
    const spec = only(await classDiagramsOfFiles(files.slice(0, 4)));
    expect(rel(spec)).toEqual(['Order association Client', 'Order inheritance Entity', 'Order implementation IRule', 'Order association Item']);
  });

  it('returns no diagram when there are no classes', async () => {
    expect(await classDiagramsOfFiles([{ path: 'x.ts', content: 'export const a = 1;' }])).toEqual([]);
    expect(await readClasses([{ path: 'README.md', content: 'class X {}' }])).toEqual([]);
  });

  it.each(['../sync', '../commands'])('produces valid, renderable diagrams for this repo (%s)', async (dir) => {
    const diagrams = await extractClasses(here(dir), { name: 'open-arch-kit' });
    expect(diagrams.length).toBeGreaterThan(0);
    for (const d of diagrams) {
      const parsed = parseDiagram(d.spec);
      const out = await renderDiagram(parsed);
      expect(out.svg).toContain('<svg');
    }
    expect(diagrams[0]?.spec.lead).toMatch(/^Generado por Oak /);
    if (dir === '../sync') expect(diagrams[0]?.spec.classes.map((c) => c.id)).toEqual(expect.arrayContaining(['YMapLike', 'YDocLike', 'JsonSync']));
  });
});

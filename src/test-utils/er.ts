import { DiagramSpecSchema, type ErSpec } from 'oak-format/engine/types.js';

export const erSpec = (input: unknown): ErSpec => {
  const spec = DiagramSpecSchema.parse(input);
  if (spec.type !== 'er') throw new Error('expected an er diagram');
  return spec;
};

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

interface NormalizedColumn {
  name: string;
  type?: string;
  key?: string;
  nullable: boolean;
}

interface NormalizedEntity {
  id: string;
  columns: NormalizedColumn[];
}

interface NormalizedRelation {
  from: string;
  to: string;
  fromCard: string;
  toCard: string;
  identifying: boolean;
}

interface SpecLike {
  entities?: readonly {
    id: string;
    columns?: readonly { name: string; type?: string; key?: string; nullable?: boolean }[];
  }[];
  relations?: readonly {
    from: string;
    to: string;
    fromCard?: string;
    toCard?: string;
    identifying?: boolean;
  }[];
}

/** An ER diagram reduced to what a database keeps, in a fixed order, to compare two of them. */
export function normalizeSpec(spec: SpecLike): { entities: NormalizedEntity[]; relations: NormalizedRelation[] } {
  const many = (card: string): boolean => card === 'many' || card === 'zero-many';
  const entities = (spec.entities ?? [])
    .map((entity): NormalizedEntity => ({
      id: entity.id,
      columns: (entity.columns ?? []).map((column): NormalizedColumn => ({
        name: column.name,
        ...(column.type !== undefined && { type: column.type }),
        ...(column.key !== undefined && { key: column.key }),
        nullable: column.nullable === true,
      })),
    }))
    .sort((a, b) => byText(a.id, b.id));
  const relations = (spec.relations ?? [])
    .map((relation): NormalizedRelation => {
      const fromCard = relation.fromCard ?? 'one';
      const toCard = relation.toCard ?? 'zero-many';
      if (many(fromCard) && many(toCard)) {
        const [from, to] = [relation.from, relation.to].sort(byText);
        return {
          from: from ?? relation.from,
          to: to ?? relation.to,
          fromCard: 'zero-many',
          toCard: 'zero-many',
          identifying: false,
        };
      }
      return {
        from: relation.from,
        to: relation.to,
        fromCard,
        toCard,
        identifying: relation.identifying === true,
      };
    })
    .sort((a, b) => byText(`${a.from}>${a.to}`, `${b.from}>${b.to}`));
  return { entities, relations };
}

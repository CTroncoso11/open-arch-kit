export interface QueryRow {
  [key: string]: unknown;
}

export const tableKey = (schema: string, name: string): string => `${schema}\u0000${name}`;

export const sameNameIgnoringCase = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export function findField(row: QueryRow, names: readonly string[]): unknown {
  for (const name of names) {
    if (Object.hasOwn(row, name)) {
      const value = row[name];
      if (value !== undefined && value !== null) return value;
    }
  }
  const lower = names.map((name) => name.toLowerCase());
  for (const [key, value] of Object.entries(row)) {
    if (value !== undefined && value !== null && lower.includes(key.toLowerCase())) return value;
  }
  return undefined;
}

export function textValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'bigint') return value.toString();
  return undefined;
}

export function textAt(row: QueryRow, names: readonly string[]): string | undefined {
  return textValue(findField(row, names));
}

export function numberValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())) return Number(value);
  return undefined;
}

export function numberAt(row: QueryRow, names: readonly string[]): number | undefined {
  return numberValue(findField(row, names));
}

export function flagValue(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'bigint') return value !== 0n;
  if (typeof value === 'string') return ['1', 't', 'true', 'yes', 'y', 'on'].includes(value.trim().toLowerCase());
  return false;
}

export function tableNameOfRow(row: QueryRow): { schema: string; table: string } | undefined {
  const schema = textAt(row, ['schema_name', 'table_schema']);
  const table = textAt(row, ['table_name']);
  return schema && table ? { schema, table } : undefined;
}

export function tableOfRow(row: QueryRow): { schema: string; table: string; column: string } | undefined {
  const found = tableNameOfRow(row);
  const column = textAt(row, ['column_name']);
  return found && column ? { ...found, column } : undefined;
}

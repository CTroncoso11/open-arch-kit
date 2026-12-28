import type { Definitions } from 'oak-format/engine/specs/look.js';
import { shelvesOf, type Shelf } from 'oak-format/engine/model/four/shelves.js';

const listOf = <T>(shelf: Shelf<T>): Record<string, T> =>
  Object.fromEntries(
    shelf.names().flatMap((name): [string, T][] => {
      const kept = shelf.find(name);
      return kept ? [[name, kept.value]] : [];
    }),
  );

/** The definitions with what their packages give, by the names that a person can write: `critical` and `brand.critical`. */
export function withPackaged(definitions: Definitions): Definitions {
  if (definitions.packages === undefined) return definitions;
  const { colors, palette, styles, motions, packets, icons, values, templates, transitions, effects } = shelvesOf(definitions);
  const light = Object.entries(listOf(palette)).map(([name, [color]]): [string, string] => [name, color]);
  return {
    ...definitions,
    colors: { ...Object.fromEntries(light), ...listOf(colors) },
    styles: {
      ...definitions.styles,
      ...Object.fromEntries(
        styles.names().flatMap((name) => {
          const found = styles.find(name);
          return found ? [[`.${name}`, found.rule]] : [];
        }),
      ),
    },
    motions: listOf(motions),
    packets: listOf(packets),
    icons: listOf(icons),
    values: listOf(values),
    templates: listOf(templates),
    transitions: listOf(transitions),
    effects: listOf(effects),
  };
}

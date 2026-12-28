import { createContext, use, type ComponentProps } from 'react';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { ColorPicker } from '../ui/ColorPicker';
import { useDefinitions, withFileColors } from './look';

/** The named colours to offer where they are not those that the diagram on the canvas sees. */
export const PaintColors = createContext<Definitions['colors'] | undefined>(undefined);

/** The colour picker with the named colours of the file. */
export function PaintPicker({ swatches, ...rest }: ComponentProps<typeof ColorPicker>) {
  const { colors } = useDefinitions();
  return <ColorPicker {...rest} swatches={withFileColors(swatches, use(PaintColors) ?? colors, rest.value)} />;
}

import { createContext, use } from 'react';
import type { PacketDefineArgs } from '../../../../src/commands/scene-args.ts';
import { ownIconKey } from 'oak-format/engine/model/icons/own.js';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import type { PacketDefinition } from 'oak-format/engine/model/scene/data.js';
import { FORMAT_STYLES, type Definitions } from 'oak-format/engine/specs/look.js';
import { runUiAll, type UiRun, type UiRunOptions } from '../../commands/run';
import { useDefinitions, type PanelLevel, type StyleLevel } from '../styles/look';

/* What the packets panel and the icon field read and write in the open file. */

export type OwnIcons = Readonly<Record<string, string>>;
const NONE = {};

export const iconsOf = ({ place }: PanelLevel): OwnIcons => definitionsIn(place.owner).icons ?? NONE;

/** The text of the own icon that this value names, or undefined for any other icon and for one that is not there. */
export function ownIconOf(icons: OwnIcons, value: string | undefined): string | undefined {
  const key = ownIconKey(value);
  return key !== undefined && Object.hasOwn(icons, key) ? icons[key] : undefined;
}

/** What can be named where it is not what the diagram on the canvas sees: a packet of all the pages does not see what one page has. */
interface Scope {
  icons: OwnIcons;
  level: StyleLevel;
}
export const IconScope = createContext<Scope | undefined>(undefined);

/** The own icons to offer, and the level where a new one goes when it has to be said. */
export function useOwnIcons(): { icons: OwnIcons; level?: StyleLevel } {
  const { icons = NONE } = useDefinitions();
  return use(IconScope) ?? { icons };
}

/** A packet with its colours as they are drawn. */
export const finalPacket = (packet: PacketDefinition, colors: Definitions['colors']): PacketDefinition =>
  definitionsIn(resolveLook({ format: FORMAT_STYLES, colors, packets: { it: packet } })).packets?.it ?? {};

export const definePackets = (calls: readonly PacketDefineArgs[], options: UiRunOptions = {}): UiRun =>
  runUiAll(calls.map((args) => ({ name: 'packet_define', args })), { keepSelection: true, ...options });
export const definePacket = (args: PacketDefineArgs, options?: UiRunOptions): UiRun => definePackets([args], options);

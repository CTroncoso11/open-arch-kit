import { ANIMATION_COMMANDS } from './animation.js';
import { CHART_COMMANDS } from './chart.js';
import { COMMENT_COMMANDS } from './comments.js';
import { DATA_COMMANDS } from './data-edit.js';
import { EDGE_COMMANDS } from './edges.js';
import { ELEMENT_COMMANDS } from './elements.js';
import { ER_COMMANDS } from './er.js';
import { FOUR_COMMANDS } from './four.js';
import { PACKAGE_COMMANDS } from './package-edit.js';
import { GANTT_COMMANDS } from './gantt.js';
import { LAYOUT_COMMANDS } from './layout.js';
import { LOOK_COMMANDS } from './look.js';
import { MOTION_COMMANDS } from './motion-define.js';
import { ORDER_COMMANDS } from './order.js';
import { PACKET_COMMANDS } from './packet-define.js';
import { PAGE_COMMANDS } from './pages.js';
import { PART_COMMANDS } from './parts.js';
import { RAW_COMMANDS } from './raw.js';
import { READY_COMMANDS } from './ready.js';
import { RESIZE_COMMANDS } from './resize.js';
import { ROTATE_COMMANDS } from './rotate.js';
import { SANKEY_COMMANDS } from './sankey.js';
import { SCENARIO_COMMANDS } from './scenario.js';
import { SERVICE_COMMANDS } from './service.js';
import { TABLE_COMMANDS } from './table.js';
import { TOPIC_COMMANDS } from './topic.js';
import type { Command } from './types.js';

/** Every command the editor and the agent share, in catalogue order. */
export const COMMANDS: readonly Command[] = [
  ...LAYOUT_COMMANDS,
  ...RESIZE_COMMANDS,
  ...ROTATE_COMMANDS,
  ...ELEMENT_COMMANDS,
  ...LOOK_COMMANDS,
  ...MOTION_COMMANDS,
  ...PACKET_COMMANDS,
  ...FOUR_COMMANDS,
  ...PACKAGE_COMMANDS,
  ...EDGE_COMMANDS,
  ...ER_COMMANDS,
  ...TABLE_COMMANDS,
  ...PART_COMMANDS,
  ...CHART_COMMANDS,
  ...SANKEY_COMMANDS,
  ...TOPIC_COMMANDS,
  ...GANTT_COMMANDS,
  ...ANIMATION_COMMANDS,
  ...SCENARIO_COMMANDS,
  ...READY_COMMANDS,
  ...SERVICE_COMMANDS,
  ...DATA_COMMANDS,
  ...ORDER_COMMANDS,
  ...COMMENT_COMMANDS,
  ...PAGE_COMMANDS,
  ...RAW_COMMANDS,
];

const BY_NAME: ReadonlyMap<string, Command> = new Map(COMMANDS.map((c) => [c.name, c]));

export const commandByName = (name: string): Command | undefined => BY_NAME.get(name);

export const COMMAND_NAMES: readonly string[] = COMMANDS.map((c) => c.name);

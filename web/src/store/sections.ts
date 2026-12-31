/**
 * The sections of the panels that a person can close. The browser keeps these names: they are not of any language, and a
 * new title does not change them. The same section in two panels has one name, and closes in both.
 */
export const SECTIONS = [
  'carriedBody', 'effects', 'order', 'lineLook', 'meter', 'motion', 'label', 'shape', 'boxLook', 'readyLooks', 'page', 'liveTable', 'text',
  'color', 'group', 'shortcuts', 'align', 'distribute', 'position', 'tap', 'latency', 'ganttMarkers', 'ganttHolidays', 'ganttBaseline',
  'chartData', 'chartSettings', 'tapReply', 'motionTrack', 'motionChanges', 'effectActions', 'motionMore', 'animationSettings', 'stylePaint',
  'styleBorder', 'styleConnections', 'usedIn', 'fileColors', 'templateFields', 'readyElements', 'classes', 'ownIcons', 'boxTexts', 'packetData',
  'packetContent', 'packetPaint', 'boxData',
] as const;
export type SectionId = (typeof SECTIONS)[number];

export const isSection = (value: unknown): value is SectionId => SECTIONS.some((id) => id === value);

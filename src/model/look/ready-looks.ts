import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { selectorKeys } from 'oak-format/engine/model/look/table.js';

/* Whole looks that are ready: the page, the zones, the boxes and the lines at once. Each one is only styles of the file, so a person can change any part of it later. */

export const READY_LOOKS = ['signal', 'blueprint', 'terminal', 'paper', 'pastel', 'ink'] as const;
export type ReadyLook = (typeof READY_LOOKS)[number];

/** The styles that a ready look writes, and that taking it out removes. */
export const READY_SELECTORS = ['page', 'zone', 'node', 'edge'] as const;
export type ReadySelector = (typeof READY_SELECTORS)[number];

type Look = Readonly<Record<string, Json>>;

const LOOKS: Readonly<Record<ReadyLook, Readonly<Record<ReadySelector, Look>>>> = {
  signal: {
    page: { fill: '#05080f', aura: '#0e749055', auraTo: '#7e22ce45', pattern: 'grid', patternColor: '#67e8f90f', patternSize: 40, pad: 44, font: 'mono', textColor: '#e6edf7', subColor: '#7f93b2', accent: '#22d3ee', surface: '#0b1220', stroke: '#1f2d45', series: ['#22d3ee', '#f472b6', '#a78bfa', '#34d399', '#fbbf24', '#60a5fa'] },
    zone: { fill: '#0b122066', stroke: '#1f3a4d', line: 'dashed', radius: 18, textColor: '#67e8f9', titleFill: '#0b122000' },
    node: { fill: '#0a1a22', stroke: '#22d3ee', weight: 1.3, radius: 12, textColor: '#e6edf7', subColor: '#7fb0b8', iconFill: '#0e2a33', iconColor: '#67e8f9', glow: 6 },
    edge: { color: '#22d3ee', corner: 18, end: 'open', labelFill: '#0a1220', labelStroke: '#1f3a4d', labelColor: '#a5f3fc' },
  },
  blueprint: {
    page: { fill: '#0b3a6e', fillTo: '#0a2f5a', pattern: 'grid', patternColor: '#ffffff1f', patternSize: 24, pad: 36, font: 'mono', textColor: '#f1f7ff', subColor: '#b4d0ee', accent: '#9fd0ff', surface: '#0d437e', stroke: '#6fa8dc', series: ['#9fd0ff', '#ffd48a', '#a7f0c8', '#ffb3b3', '#d6c2ff'] },
    zone: { fill: '#ffffff0a', stroke: '#9fd0ff', line: 'dashed', radius: 0, textColor: '#cfe6ff', titleFill: '#ffffff00' },
    node: { fill: '#0d437e', stroke: '#e6f2ff', weight: 1.4, radius: 0, textColor: '#f1f7ff', subColor: '#b4d0ee', iconFill: '#ffffff14', iconColor: '#f1f7ff', shadow: 'none' },
    edge: { color: '#e6f2ff', corner: 0, labelFill: '#0b3a6e', labelColor: '#f1f7ff' },
  },
  terminal: {
    page: { fill: '#060a06', pattern: 'lines', patternColor: '#4ade8012', patternSize: 6, pad: 32, font: 'mono', textColor: '#bbf7d0', subColor: '#5fa877', accent: '#4ade80', surface: '#0a140b', stroke: '#1f4d2b', series: ['#4ade80', '#facc15', '#38bdf8', '#fb7185', '#c084fc'] },
    zone: { fill: '#0a140b99', stroke: '#1f4d2b', radius: 0, textColor: '#4ade80', titleFill: '#0a140b' },
    node: { fill: '#0a140b', stroke: '#4ade80', weight: 1.2, radius: 0, textColor: '#bbf7d0', subColor: '#5fa877', iconFill: '#12291a', iconColor: '#4ade80', shadow: 'none' },
    edge: { color: '#4ade80', corner: 0, labelFill: '#060a06', labelColor: '#86efac' },
  },
  paper: {
    page: { fill: '#fdf6e3', fillTo: '#f5e6c8', pattern: 'dots', patternColor: '#b5892a55', patternSize: 22, pad: 32, font: 'hand', textColor: '#3b2f1a', subColor: '#7a6748', accent: '#b45309', surface: '#fffdf5', stroke: '#d9c49a', series: ['#b45309', '#4d7c0f', '#0369a1', '#be185d', '#7c3aed'] },
    zone: { fill: '#ffffff66', stroke: '#c9ad74', line: 'dashed', radius: 14, textColor: '#7a4a10', titleFill: '#ffffff00' },
    node: { fill: '#fffdf5', stroke: '#3b2f1a', weight: 1.8, radius: 8, textColor: '#3b2f1a', subColor: '#7a6748', iconFill: '#f5e6c8', iconColor: '#b45309', shadow: 'hard' },
    edge: { color: '#b45309', corner: 14, labelFill: '#fffdf5', labelStroke: '#d9c49a', labelColor: '#7a4a10' },
  },
  pastel: {
    page: { fill: '#fdfcff', aura: '#c7d2fe99', auraTo: '#fbcfe899', pad: 36, textColor: '#312e4b', subColor: '#6f6a91', accent: '#6d5bd0', surface: '#ffffff', stroke: '#ddd6fe', series: ['#8b7cf6', '#f472b6', '#38bdf8', '#34d399', '#fbbf24'] },
    zone: { fill: '#ffffff80', stroke: '#ddd6fe', radius: 24, textColor: '#6d5bd0', titleFill: '#ffffff00' },
    node: { fill: '#ffffff', fillTo: '#f3f0ff', stroke: '#c4b5fd', weight: 1.4, radius: 16, textColor: '#312e4b', subColor: '#6f6a91', iconFill: '#ede9fe', iconColor: '#6d5bd0', shadow: 'soft', shadowColor: '#8b7cf6' },
    edge: { color: '#8b7cf6', corner: 24, labelFill: '#ffffff', labelStroke: '#ddd6fe', labelColor: '#5b4bb8' },
  },
  ink: {
    page: { fill: '#ffffff', pad: 28, textColor: '#111111', subColor: '#555555', accent: '#111111', surface: '#ffffff', stroke: '#bbbbbb', series: ['#111111', '#6b7280', '#9ca3af', '#374151', '#d1d5db'] },
    zone: { fill: '#f6f6f6', stroke: '#111111', line: 'dotted', radius: 0, textColor: '#111111', titleFill: '#ffffff00' },
    node: { fill: '#ffffff', stroke: '#111111', weight: 1.6, radius: 0, textColor: '#111111', subColor: '#555555', iconFill: '#f1f1f1', iconColor: '#111111', shadow: 'none' },
    edge: { color: '#111111', corner: 0, labelFill: '#ffffff', labelColor: '#111111' },
  },
};

/** In a chart and a sankey the colour of a piece tells its series, so the boxes keep theirs. */
const COLOURED: ReadonlySet<string> = new Set(['chart', 'sankey']);

/** The styles of a ready look for some types of diagram: only what all of them take. */
export function readyStyles(look: ReadyLook, types: readonly string[]): [ReadySelector, JsonObject][] {
  return READY_SELECTORS.flatMap((selector): [ReadySelector, JsonObject][] => {
    if (selector === 'node' && types.some((type) => COLOURED.has(type))) return [];
    const takes = (key: string): boolean => types.every((type) => selectorKeys(selector, type).includes(key));
    return [[selector, Object.fromEntries(Object.entries(LOOKS[look][selector]).filter(([key]) => takes(key)))]];
  });
}

/** What a small drawing of a ready look needs: its page, its box and its line. */
export const readyLook = (look: ReadyLook): Readonly<Record<ReadySelector, Look>> => LOOKS[look];

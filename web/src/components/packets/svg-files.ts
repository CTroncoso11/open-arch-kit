import { packetsPanelTexts } from '../../../../src/i18n/packets-panel.ts';
import { sceneTexts } from 'oak-format/engine/i18n/scene.js';
import { readOwnIcon } from 'oak-format/engine/model/icons/own-svg.js';
import { iconTextProblem } from 'oak-format/engine/model/icons/own.js';
import { ICON_BYTES_MAX } from 'oak-format/engine/model/limits.js';
import { currentFileDoc, useDoc, watchPlace } from '../../store/doc';
import { isNameTaken, lookNameFrom, panelLevels, type StyleLevel } from '../styles/look';
import { definePackets, iconsOf } from './packet-data';

const texts = packetsPanelTexts();

type SvgReading = { ok: true; svg: string } | { ok: false; reason: string };

const EXTENSION = /\.svg$/i;
const isSvg = ({ name, type }: File): boolean => type === 'image/svg+xml' || EXTENSION.test(name);

/** The text of an .svg that Oak can draw, or why it cannot. The size is looked at before reading, so a huge file is not opened. */
export async function readSvgFile(file: File): Promise<SvgReading> {
  if (!isSvg(file)) return { ok: false, reason: texts.notSvg };
  if (file.size > ICON_BYTES_MAX) return { ok: false, reason: sceneTexts().iconTooBig(ICON_BYTES_MAX / 1024) };
  let svg: string;
  try {
    svg = await file.text();
  } catch {
    return { ok: false, reason: texts.unreadable };
  }
  const reason = iconTextProblem(svg);
  if (reason !== undefined) return { ok: false, reason };
  const reading = readOwnIcon(svg);
  return reading.ok ? { ok: true, svg } : reading;
}

/** A free name for an icon, from that of its file. */
export function iconNameFor(fileName: string, isTaken: (name: string) => boolean): string {
  const typed = fileName.replace(EXTENSION, '');
  const base = lookNameFrom(typed) ?? lookNameFrom(`${texts.iconBase} ${typed}`) ?? texts.iconBase;
  let name = base;
  for (let i = 2; isTaken(name); i++) name = `${base}-${i}`;
  return name;
}

export interface IconsAdded {
  /** The icons that the file has now, also those that it already had with the same drawing. */
  names: string[];
  /** One text for each file that was refused. */
  problems: string[];
}

/** Puts .svg files in the open file as own icons, all in one undo step. `level` goes only in a file with pages. */
export async function addIconFiles(files: readonly File[], level?: StyleLevel): Promise<IconsAdded> {
  const isStillHere = watchPlace();
  const readings = await Promise.all(files.map(async (file) => ({ file: file.name, reading: await readSvgFile(file) })));
  const problems = readings.flatMap(({ file, reading }) => (reading.ok ? [] : [texts.refused(file, reading.reason)]));
  if (!isStillHere()) return { names: [], problems };
  const doc = currentFileDoc();
  const levels = doc ? panelLevels(doc, useDoc.getState().page) : [];
  const known = new Map(levels.filter((l) => level === undefined || l.level === level).flatMap((l) => Object.entries(iconsOf(l)).map(([name, svg]) => [svg, name] as const)));
  const fresh: { name: string; svg: string }[] = [];
  const names = readings.flatMap(({ file, reading }) => {
    if (!reading.ok) return [];
    const { svg } = reading;
    const same = known.get(svg);
    if (same !== undefined) return [same];
    const name = iconNameFor(file, (n) => fresh.some((icon) => icon.name === n) || isNameTaken(levels, 'icons', n));
    known.set(svg, name);
    fresh.push({ name, svg });
    return [name];
  });
  if (fresh.length === 0) return { names: [...new Set(names)], problems };
  const { changed } = definePackets(fresh.map((icon) => ({ action: 'set_icon', ...icon, ...(level ? { level } : {}) })));
  return { names: changed ? [...new Set(names)] : [], problems };
}

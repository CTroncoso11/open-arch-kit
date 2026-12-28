import type { GanttTaskStatus } from 'oak-format/engine/types.js';
import { type GanttInput, type GanttTaskInput, IdPool, type Losses, pick } from '../shared.js';
import { baseFields, decodeText, type MermaidSource, oneLine } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

type SectionInput = GanttInput['sections'][number];

const TAGS = new Set(['done', 'active', 'crit', 'milestone']);

const DATE_TOKENS: Record<string, { part?: 'y' | 'm' | 'd'; re: string }> = {
  YYYY: { part: 'y', re: '(\\d{4})' },
  YY: { part: 'y', re: '(\\d{2})' },
  MM: { part: 'm', re: '(\\d{1,2})' },
  M: { part: 'm', re: '(\\d{1,2})' },
  DD: { part: 'd', re: '(\\d{1,2})' },
  D: { part: 'd', re: '(\\d{1,2})' },
  HH: { re: '\\d{1,2}' },
  H: { re: '\\d{1,2}' },
  mm: { re: '\\d{1,2}' },
  ss: { re: '\\d{1,2}' },
};

/** Parses dates written with a dayjs format made of YYYY, YY, MM, M, DD, D (times ignored); ISO dates always work. */
function dateParser(format: string): (s: string) => string | undefined {
  const order: ('y' | 'm' | 'd')[] = [];
  const seen = new Set<string>();
  const pattern = format.replace(/YYYY|YY|MM|M|DD|D|HH|H|mm|ss|[.*+?^${}()|[\]\\]/g, (tok) => {
    const known = pick(DATE_TOKENS, tok);
    if (!known) return `\\${tok}`;
    // The same part twice is no format of a date, and many in a row take for ever to compare.
    if (seen.has(tok)) return '(?!)';
    seen.add(tok);
    if (known.part) order.push(known.part);
    return known.re;
  });
  const custom = new RegExp(`^${pattern}$`);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/;
  return (raw) => {
    const s = raw.trim();
    const m = custom.exec(s);
    const keys = m ? order : (['y', 'm', 'd'] as const);
    const found = m ?? iso.exec(s);
    if (!found) return undefined;
    const parts: Record<'y' | 'm' | 'd', string> = { y: '', m: '', d: '' };
    keys.forEach((k, i) => {
      parts[k] = found[i + 1] ?? '';
    });
    const y = parts.y.length === 2 ? `20${parts.y}` : parts.y;
    if (!y || !parts.m || !parts.d) return undefined;
    return `${y}-${parts.m.padStart(2, '0')}-${parts.d.padStart(2, '0')}`;
  };
}

function duration(s: string, losses: Losses): string | undefined {
  const m = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w|M|y)$/.exec(s.trim());
  if (!m) return undefined;
  const n = Number(m[1]);
  switch (m[2]) {
    case 'd':
    case 'w':
      return `${m[1]}${m[2]}`;
    case 'M':
      losses.add(convertTexts().gantt.months);
      return `${n * 30}d`;
    case 'y':
      losses.add(convertTexts().gantt.years);
      return `${n * 365}d`;
    default:
      losses.add(convertTexts().gantt.underADay);
      return '1d';
  }
}

export function importGantt(src: MermaidSource, losses: Losses): GanttInput {
  const pool = new IdPool();
  const known = new Map<string, string>();
  const sections: SectionInput[] = [];
  let section: SectionInput | undefined;
  let parseDate = dateParser('YYYY-MM-DD');
  let title = src.title;
  let workdays = false;
  const holidays: string[] = [];
  let previous: string | undefined;
  let count = 0;

  for (const { text } of src.lines) {
    const line = text.trim();
    if (!line) continue;
    const kw = /^(\w+)\s*(.*)$/.exec(line);
    const word = kw?.[1] ?? '';
    const rest = kw?.[2]?.trim() ?? '';
    if (!line.includes(':') || /^(title|dateFormat|axisFormat|tickInterval|excludes|includes|weekday|weekend|todayMarker|section|inclusiveEndDates|topAxis|displayMode|click|vert)\b/.test(line)) {
      switch (word) {
        case 'title':
          title = rest;
          continue;
        case 'dateFormat':
          parseDate = dateParser(rest);
          if (/[HhmsSXx]/.test(rest)) losses.add(convertTexts().gantt.times);
          continue;
        case 'excludes':
          for (const item of rest.split(/[\s,]+/).filter(Boolean)) {
            const day = parseDate(item);
            if (/^weekends?$/i.test(item)) workdays = true;
            else if (day !== undefined) holidays.push(day);
            else losses.add(convertTexts().gantt.excludes);
          }
          continue;
        case 'section':
          section = { title: rest, tasks: [] };
          sections.push(section);
          continue;
        case 'axisFormat':
        case 'tickInterval':
        case 'topAxis':
        case 'displayMode':
          losses.add(convertTexts().gantt.axisFormat);
          continue;
        case 'todayMarker':
          continue;
        case 'click':
        case 'vert':
          losses.add(convertTexts().gantt.links);
          continue;
        case 'includes':
        case 'weekday':
        case 'weekend':
        case 'inclusiveEndDates':
          losses.add(convertTexts().gantt.ignored(word));
          continue;
      }
      if (!line.includes(':')) {
        losses.skipped(line);
        continue;
      }
    }

    const colon = line.indexOf(':');
    const name = oneLine(decodeText(line.slice(0, colon)));
    const items = line.slice(colon + 1).split(',').map((s) => s.trim()).filter(Boolean);
    const tags = new Set<string>();
    while (items.length > 0 && TAGS.has(items[0] ?? '')) tags.add(items.shift() ?? '');
    let rawId: string | undefined;
    let startSpec: string | undefined;
    let endSpec: string | undefined;
    if (items.length === 1) [endSpec] = items;
    else if (items.length === 2) [startSpec, endSpec] = items;
    else if (items.length >= 3) [rawId, startSpec, endSpec] = items;
    if (items.length > 3) losses.add(convertTexts().gantt.extraData(name));

    count++;
    const id = rawId !== undefined ? pool.id(rawId, 't') : pool.fresh(`t${count}`);
    if (rawId !== undefined) known.set(rawId, id);
    const task: GanttTaskInput = { id, name };

    const after = /^after\s+(.+)$/.exec(startSpec ?? '');
    if (after) {
      const refs = (after[1] ?? '').split(/\s+/).filter(Boolean).flatMap((r) => {
        const k = known.get(r);
        if (k === undefined) losses.add(convertTexts().gantt.unknownDependency(name, r));
        return k === undefined ? [] : [k];
      });
      const [only] = refs;
      if (refs.length === 1 && only !== undefined) task.after = only;
      else if (refs.length > 1) task.after = refs;
    } else if (startSpec !== undefined) {
      const d = parseDate(startSpec);
      if (d) task.start = d;
      else losses.add(convertTexts().gantt.unknownStart(name, startSpec));
    }
    if (task.start === undefined && task.after === undefined) {
      if (previous === undefined) throw new Error(convertTexts().gantt.noStart(name));
      task.after = previous;
    }

    const milestone = tags.has('milestone');
    if (endSpec !== undefined) {
      const until = /^until\s+(.+)$/.exec(endSpec);
      const dur = until ? undefined : duration(endSpec, losses);
      const end = until ? undefined : parseDate(endSpec);
      if (until) {
        losses.add(convertTexts().gantt.until(name));
        task.duration = '1d';
      } else if (dur !== undefined) {
        if (!(milestone && /^0(\.0+)?[dw]$/.test(dur))) task.duration = dur;
      } else if (end !== undefined) task.end = end;
      else losses.add(convertTexts().gantt.unknownEnd(name, endSpec));
    }
    if (milestone) task.milestone = true;
    else if (task.duration === undefined && task.end === undefined) task.duration = '1d';

    let status: GanttTaskStatus | undefined;
    if (tags.has('done')) status = 'done';
    else if (tags.has('active')) status = 'active';
    else if (tags.has('crit')) status = 'risk';
    if (tags.has('crit') && status !== 'risk') losses.add(convertTexts().gantt.critDropped(name));
    if (status) task.status = status;

    if (!section) {
      section = { title: title ?? convertTexts().gantt.tasks, tasks: [] };
      sections.push(section);
    }
    section.tasks.push(task);
    previous = id;
  }

  const used = sections.filter((s) => s.tasks.length > 0);
  if (used.length === 0) throw new Error(convertTexts().gantt.noTasks);
  const spec: GanttInput = { type: 'gantt', ...baseFields(src), sections: used };
  if (title) spec.title = title;
  if (workdays) spec.workdays = true;
  if (holidays.length > 0) spec.holidays = [...new Set(holidays)];
  return spec;
}

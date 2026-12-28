import type { JsonObject } from 'oak-format/engine/model/model.js';
import { placeEvents } from 'oak-format/engine/model/data/topic/place.js';
import { DATA_LIMITS } from 'oak-format/engine/model/data/types.js';
import { objects, str } from 'oak-format/engine/model/parts/common.js';
import { eventOf, freshGroupTitle, partitionsOf } from '../../../../../src/model/parts/topic.ts';
import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { topicTexts } from 'oak-format/engine/i18n/topic.js';
import { runUi } from '../../../commands/run';
import { Button } from '../../ui/Button';
import { CAPTION } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Segmented } from '../../ui/Segmented';
import { TextInput } from '../../ui/TextInput';
import { Glyph } from '../../ui/Glyph';
import { DELETE } from './HandData';
import { Labeled } from './QueryFields';
import type { PartExtraProps } from './types';
import { useShownRow } from './useShownRow';

const edit = (args: JsonObject): void => void runUi('topic_edit', args, { keepSelection: true });

const HEADING = 'pt-3 pb-1 text-[10px] font-bold tracking-[.1em] text-muted uppercase';

/** How a group reads, in plain words, and the times that make it so. */
const PACES = {
  upToDate: { paceMs: null, stopMs: null, backMs: null },
  slow: { paceMs: 1500, stopMs: null, backMs: null },
  off: { paceMs: null, stopMs: 2300, backMs: 7300 },
} as const;

function paceOf(group: JsonObject): keyof typeof PACES | 'custom' {
  const same = Object.entries(PACES).find(([, times]) => Object.entries(times).every(([key, value]) => (group[key] ?? null) === value));
  return same?.[0] === 'upToDate' || same?.[0] === 'slow' || same?.[0] === 'off' ? same[0] : 'custom';
}

/** The partitions of the topic, its events and who reads them. */
export function TopicEditor({ doc, path }: PartExtraProps) {
  const t = topicTexts().panel;
  const list = useShownRow(path);
  const partitions = partitionsOf(doc);
  const events = objects(doc.events);
  const groups = objects(doc.groups);
  const placed = placeEvents(events.map(eventOf), partitions);

  return (
    <div ref={list} className="px-3.5">
      <h3 className={HEADING}>{t.partitions}</h3>
      <div className="flex items-center gap-2">
        <IconButton label={t.fewer} disabled={partitions <= 1} onClick={() => edit({ action: 'partitions', count: partitions - 1 })}>
          <Glyph name="minus" className="size-4" />
        </IconButton>
        <output aria-live="polite" className="min-w-6 text-center text-sm font-bold text-navy tabular-nums">
          {partitions}
        </output>
        <IconButton label={t.more} disabled={partitions >= DATA_LIMITS.partitions} onClick={() => edit({ action: 'partitions', count: partitions + 1 })}>
          <Glyph name="add" className="size-4" />
        </IconButton>
      </div>
      <div className="pt-2">
        <Labeled label={t.keyName}>{(id) => <TextInput id={id} mode="blur" value={str(doc.keyName)} onCommit={(keyName) => edit({ action: 'partitions', keyName })} />}</Labeled>
      </div>

      <h3 className={HEADING}>{t.events}</h3>
      <ul className="flex flex-col gap-1">
        {events.map((event, i) => (
          <li key={i} data-on={path === `events.${i}` || undefined} className="flex items-center gap-1 rounded data-on:bg-brand/15">
            <TextInput aria-label={t.key(i + 1)} mode="blur" placeholder={t.keyHint} value={str(event.key)} onCommit={(key) => edit({ action: 'set_event', index: i, key })} />
            <TextInput
              aria-label={t.label(i + 1)}
              mode="blur"
              value={str(event.label)}
              onCommit={(label) => {
                if (label.trim() !== '') edit({ action: 'set_event', index: i, label });
              }}
            />
            <span className={`${CAPTION} flex-none tabular-nums`} title={t.where(placed[i]?.partition ?? 0, placed[i]?.offset ?? 0)}>
              P{placed[i]?.partition}
            </span>
            <IconButton label={t.removeEvent(i + 1)} variant="ghost" className={DELETE} onClick={() => edit({ action: 'delete_event', index: i })}>
              <Glyph name="remove" className="size-4" />
            </IconButton>
          </li>
        ))}
      </ul>
      <Button className="mt-1 w-full" disabled={events.length >= DATA_LIMITS.events} onClick={() => edit({ action: 'add_event', label: modelTexts().topic.newEvent, key: str(events.at(-1)?.key) })}>
        <Glyph name="add" className="size-4" />
        {t.addEvent}
      </Button>

      <h3 className={HEADING}>{t.groups}</h3>
      <ul className="flex flex-col gap-2">
        {groups.map((group, i) => {
          const name = str(group.title) || str(group.id);
          const pace = paceOf(group);
          return (
            <li key={str(group.id)} data-on={path === `groups.${i}` || undefined} className="flex flex-col gap-1 rounded border border-line p-1 data-on:bg-brand/15">
              <div className="flex items-center gap-1">
                <TextInput aria-label={t.groupName(i + 1)} mode="blur" value={name} onCommit={(title) => edit({ action: 'set_group', index: i, title })} />
                <IconButton label={t.removeGroup(name)} variant="ghost" className={DELETE} onClick={() => edit({ action: 'delete_group', index: i })}>
                  <Glyph name="remove" className="size-4" />
                </IconButton>
              </div>
              <Segmented
                label={t.pace(name)}
                value={pace}
                options={[
                  { value: 'upToDate', label: t.upToDate },
                  { value: 'slow', label: t.slow },
                  { value: 'off', label: t.off },
                  ...(pace === 'custom' ? [{ value: 'custom', label: t.custom }] : []),
                ]}
                onChange={(v) => {
                  if (v === 'upToDate' || v === 'slow' || v === 'off') edit({ action: 'set_group', index: i, ...PACES[v] });
                }}
              />
            </li>
          );
        })}
      </ul>
      <Button className="mt-1 w-full" disabled={groups.length >= DATA_LIMITS.groups} onClick={() => edit({ action: 'add_group', title: freshGroupTitle(doc) })}>
        <Glyph name="add" className="size-4" />
        {t.addGroup}
      </Button>
    </div>
  );
}

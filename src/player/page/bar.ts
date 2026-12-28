import { playTexts } from 'oak-format/engine/i18n/play.js';
import { HIDDEN, isPrivateName } from 'oak-format/engine/model/data/private.js';
import type { PlayableCase, Programs } from 'oak-format/engine/player/programs.js';
import type { Stage } from 'oak-format/engine/player/stage.js';
import { caseTitle, statusOf, verdictOf } from 'oak-format/engine/player/words.js';
import { BAR_CLASS } from './data.js';

export interface Moments {
  column: string;
  names: readonly string[];
  pick: (index: number) => void;
}

const ICONS = {
  good: 'M3 8.5l3.2 3.2L13 4.5',
  bad: 'M4 4l8 8M12 4l-8 8',
  play: 'M5 3l8 5-8 5z',
  pause: 'M5 3v10M11 3v10',
  back: 'M3 8a5 5 0 1 0 1.5-3.5M3 2.5v3h3',
} as const;

/** The controls of a stage in a page without a framework. */
export function mountBar(bar: HTMLElement, stage: Stage, programs: Programs, moments: Moments | undefined): void {
  const page = bar.ownerDocument;
  const { stage: t, play, pause } = playTexts();
  const { cases, taps } = programs;

  const make = <K extends keyof HTMLElementTagNameMap>(name: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
    const el = page.createElement(name);
    if (cls) el.className = `${BAR_CLASS}-${cls}`;
    if (text) el.textContent = text;
    return el;
  };
  const icon = (name: keyof typeof ICONS, cls = ''): SVGElement => {
    const svg = page.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    if (cls) svg.setAttribute('class', `${BAR_CLASS}-${cls}`);
    const path = page.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  };
  const button = (onPress: () => void, cls = ''): HTMLButtonElement => {
    const el = make('button', cls);
    el.type = 'button';
    el.addEventListener('click', onPress);
    return el;
  };

  const row = make('div', 'row');
  const all = button(() => (stage.state.isAll ? stage.stopAll() : stage.playAll()));
  const toggle = button(() => (stage.state.playback?.playing ? stage.state.playback.pause() : stage.state.playback?.play()));
  const reset = button(() => stage.reset());
  reset.append(icon('back'), t.reset);
  const tabs = cases.map((item) => {
    const tab = button(() => stage.playCase(item.id), 'tab');
    return { item, tab };
  });
  const select = make('select');
  select.setAttribute('aria-label', t.pickCase);
  const options = cases.map((item) => {
    const option = make('option');
    option.value = item.id;
    return { item, option };
  });
  const nothing = make('option', '', t.pickCase);
  nothing.value = '';
  select.append(nothing, ...options.map(({ option }) => option));
  select.addEventListener('change', () => (select.value === '' ? stage.reset() : stage.playCase(select.value)));
  if (cases.length > 0) {
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', t.cases);
    row.append(select, ...tabs.map(({ tab }) => tab), ...(cases.length > 1 ? [all] : []));
  }
  const controls = make('div', 'row');
  controls.append(toggle, reset);
  const data = make('div', 'data');
  const status = make('div', 'status');
  status.setAttribute('role', 'status');

  if (moments) {
    const line = make('label', 'row');
    const range = make('input');
    range.type = 'range';
    range.min = '0';
    range.max = String(moments.names.length - 1);
    range.step = '1';
    range.value = range.max;
    const shown = make('output');
    const say = (): void => {
      const name = moments.names[range.valueAsNumber] ?? '';
      shown.textContent = name;
      range.setAttribute('aria-valuetext', name);
    };
    range.addEventListener('input', () => {
      say();
      moments.pick(range.valueAsNumber);
    });
    say();
    line.append(t.moment(moments.column), range, shown);
    bar.append(line);
  }
  bar.tabIndex = -1;
  const isStage = cases.length > 0 || taps.length > 0;
  if (isStage) bar.append(...(cases.length > 0 ? [row] : []), controls, data, status);

  const verdictIcon = (item: PlayableCase): SVGElement[] => {
    const verdict = verdictOf(item, stage.state.results.get(item.id));
    return verdict ? [icon(verdict.isGood ? 'good' : 'bad', verdict.isGood ? 'good' : 'bad')] : [];
  };
  let painted = '';
  const paint = (): void => {
    const { state } = stage;
    const { showing, playback, isAll, results } = state;
    const playing = playback?.playing === true;
    const text = statusOf(state, cases, taps.length > 0);
    const key = JSON.stringify([showing, playing, isAll, [...results], text]);
    if (key === painted) return;
    painted = key;
    const chosen = showing.kind === 'case' ? cases.find(({ id }) => id === showing.id) : undefined;
    for (const { item, tab } of tabs) {
      const verdict = verdictOf(item, results.get(item.id));
      tab.setAttribute('aria-pressed', String(item === chosen));
      if (verdict) tab.title = verdict.mark;
      else tab.removeAttribute('title');
      tab.setAttribute('aria-label', verdict ? `${caseTitle(item)}. ${verdict.mark}` : caseTitle(item));
      tab.replaceChildren(...verdictIcon(item), caseTitle(item));
    }
    for (const { item, option } of options) {
      const verdict = verdictOf(item, results.get(item.id));
      option.textContent = `${verdict ? (verdict.isGood ? '✓ ' : '✗ ') : ''}${caseTitle(item)}`;
    }
    select.value = chosen?.id ?? '';
    all.replaceChildren(icon(isAll ? 'pause' : 'play'), isAll ? t.stopAll : t.all);
    toggle.hidden = !playback;
    toggle.replaceChildren(icon(playing ? 'pause' : 'play'), playing ? pause : play);
    const hadFocus = controls.contains(page.activeElement);
    reset.hidden = showing.kind === 'still' || showing.kind === 'own';
    controls.hidden = toggle.hidden && reset.hidden;
    if (hadFocus && reset.hidden) (toggle.hidden ? bar : toggle).focus({ preventScroll: true });
    data.textContent = chosen?.data ? `${t.data} ${Object.entries(chosen.data).map(([name, value]) => `${name}: ${isPrivateName(name) ? HIDDEN : String(value)}`).join(' · ')}` : '';
    data.hidden = data.textContent === '';
    status.replaceChildren(...(chosen && !playing && !isAll ? verdictIcon(chosen) : []), text);
  };
  stage.subscribe(paint);
  // Its own end is seen by the clock of the stage, which says nothing while time goes on.
  const watch = (): void => {
    if (!bar.isConnected) return;
    paint();
    requestAnimationFrame(watch);
  };
  if (isStage) watch();
}

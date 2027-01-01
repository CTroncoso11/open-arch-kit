import { mount, parse, type OakTheme, type OakViewer } from 'oak-format';
import { isObject } from 'oak-format/engine/model/model.js';
import { isPagesDoc, pagesOf, type PageInfo } from 'oak-format/engine/model/pages.js';
import { linkViewTexts } from '../../../src/i18n/link-view.ts';
import { atPage } from '../store/page-address';
import { pickLang } from '../i18n/detect';
import { loadContent, tokenOf, type Loaded } from './load';
import '../index.css';
import './view.css';

const params = new URLSearchParams(location.search);
const lang = pickLang(params.get('lang'), undefined, navigator.languages);
document.documentElement.lang = lang;
const texts = linkViewTexts();

const token = tokenOf(location.pathname);
const root = document.querySelector('main');
if (!root) throw new Error('Missing main element');

root.className = 'flex h-dvh w-full flex-col overflow-hidden bg-soft text-ink outline-none';
root.tabIndex = -1;

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const theme = (): OakTheme => (darkQuery.matches ? 'dark' : 'light');
const applyThemeClass = (): void => {
  document.documentElement.classList.toggle('dark', darkQuery.matches);
};
applyThemeClass();

const stage = document.createElement('div');
stage.className = 'relative min-h-0 flex-1 overflow-hidden';
const bar = document.createElement('footer');
bar.className = 'view-bar flex shrink-0 items-center gap-3 border-t border-line bg-white px-3 py-1.5';
bar.hidden = true;
root.replaceChildren(stage, bar);

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';
const PRESSABLE = `inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-xl px-2.5 text-xs font-bold whitespace-nowrap transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${FOCUS}`;

interface Shown {
  text: string;
  page: string | undefined;
}

let viewer: OakViewer | undefined;
let shown: Shown | undefined;

function stateBox(role: 'status' | 'alert'): HTMLDivElement {
  const box = document.createElement('div');
  box.setAttribute('role', role);
  box.className = 'flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center';
  return box;
}

function paragraph(text: string, className: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.className = className;
  p.textContent = text;
  return p;
}

const openHref = (): string => atPage(`/#/s/${encodeURIComponent(token)}`, shown?.page);

function openLink(): HTMLAnchorElement {
  const link = document.createElement('a');
  link.href = openHref();
  link.target = '_blank';
  link.rel = 'noopener';
  link.className = `${PRESSABLE} text-blue hover:bg-ink/6`;
  link.textContent = texts.open;
  const opens = document.createElement('span');
  opens.className = 'sr-only';
  opens.textContent = ` (${texts.opensNew})`;
  link.append(opens);
  return link;
}

function retryButton(): HTMLButtonElement {
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = `${PRESSABLE} bg-ember text-on-ember hover:bg-[#ff9a5a]`;
  retry.textContent = texts.retry;
  retry.addEventListener('click', () => {
    root?.focus();
    void load().then(() => stage.querySelector('button')?.focus());
  });
  return retry;
}

function pageChoice(pages: PageInfo[]): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.className = 'flex min-w-0 flex-1 items-center gap-1.5';
  const label = document.createElement('label');
  label.htmlFor = 'view-page';
  label.className = 'shrink-0 text-xs font-bold text-muted max-[359px]:sr-only';
  label.textContent = texts.page;
  const select = document.createElement('select');
  select.id = 'view-page';
  select.className = `list-field h-7 min-w-0 max-w-80 cursor-pointer truncate rounded-lg border border-line bg-white pl-2 text-xs text-ink pointer-coarse:min-h-11 [&>option]:bg-white ${FOCUS}`;
  for (const page of pages) {
    const option = document.createElement('option');
    option.value = page.id;
    option.textContent = page.name;
    select.append(option);
  }
  select.addEventListener('change', () => {
    if (!shown || !viewer) return;
    shown.page = select.value;
    const link = bar.querySelector('a');
    if (link) link.href = openHref();
    // The viewer shows why when it cannot draw it.
    viewer.showPage(select.value).catch(() => undefined);
  });
  if (shown?.page !== undefined) select.value = shown.page;
  wrap.append(label, select);
  return wrap;
}

function messageParts(kind: Exclude<Loaded['kind'], 'ready'> | 'loading'): HTMLElement[] {
  const title = 'text-sm font-bold text-ink';
  const body = 'max-w-[38ch] text-sm leading-normal text-ink';
  const help = 'max-w-[38ch] text-xs leading-normal text-muted';
  switch (kind) {
    case 'loading':
      return [paragraph(texts.loading, 'text-sm text-muted')];
    case 'gone':
      return [paragraph(texts.gone, title), paragraph(texts.goneHelp, help)];
    case 'busy':
      return [paragraph(texts.busy, body), retryButton()];
    case 'noText':
      return [paragraph(texts.noText, body), openLink()];
    case 'failed':
      return [paragraph(texts.failed, title), paragraph(texts.failedHelp, help), retryButton()];
  }
}

function showMessage(kind: Exclude<Loaded['kind'], 'ready'> | 'loading'): void {
  const box = stateBox(kind === 'loading' ? 'status' : 'alert');
  box.append(...messageParts(kind));
  stage.replaceChildren(box);
}

function renderViewer(): void {
  if (!shown) return;
  viewer?.destroy();
  viewer = mount(stage, shown.text, {
    animated: true,
    theme: theme(),
    background: 'solid',
    lang,
    ...(shown.page === undefined ? {} : { page: shown.page }),
  });
}

function showDiagram(text: string): void {
  const { data } = parse(text, { lang });
  const pages = isObject(data) && isPagesDoc(data) ? pagesOf(data) : [];
  const asked = params.get('page');
  shown = { text, page: (pages.find(({ id }) => id === asked) ?? pages[0])?.id };
  renderViewer();
  const link = openLink();
  link.classList.add('ml-auto');
  bar.replaceChildren(...(pages.length > 1 ? [pageChoice(pages)] : []), link);
  bar.hidden = false;
}

async function load(): Promise<void> {
  showMessage('loading');
  const result: Loaded = token ? await loadContent(token) : { kind: 'gone' };
  if (result.kind === 'ready') showDiagram(result.content.text);
  else showMessage(result.kind);
}

darkQuery.addEventListener('change', () => {
  applyThemeClass();
  renderViewer();
});

void load();

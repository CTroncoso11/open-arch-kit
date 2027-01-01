// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mount, destroy, showPage } = vi.hoisted(() => {
  const [destroy, showPage] = [vi.fn(), vi.fn(async () => undefined)];
  return { destroy, showPage, mount: vi.fn(() => ({ destroy, showPage })) };
});
vi.mock('oak-format', async (original) => ({ ...(await original<typeof import('oak-format')>()), mount }));

const FLOW = 'flow\na "Start"\nb "End"\na -> b\n';
const PAGES = `pages "All"\n\npage one "First"\n  ${FLOW.trim().replaceAll('\n', '\n  ')}\n\npage two "Second"\n  ${FLOW.trim().replaceAll('\n', '\n  ')}\n`;

let dark: { matches: boolean; change: () => void };
let answers: Response[];

const content = (text: string): Response => Response.json({ title: 'Shop', text });
const failure = (status: number): Response => new Response(null, { status });

async function open(...next: Response[]): Promise<void> {
  answers = next;
  await import('./main');
}

const bar = (): HTMLElement => document.querySelector('footer') ?? document.body;
const button = (): HTMLButtonElement | null => document.querySelector('button');

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  document.body.innerHTML = '<main></main>';
  history.replaceState(null, '', '/e/abc?lang=en');
  dark = { matches: false, change: () => undefined };
  vi.stubGlobal('matchMedia', () => ({
    get matches() {
      return dark.matches;
    },
    addEventListener: (_type: string, listener: () => void) => {
      dark.change = listener;
    },
  }));
  vi.stubGlobal('fetch', vi.fn(async () => answers.shift() ?? failure(500)));
});

afterEach(() => vi.unstubAllGlobals());

describe('the page to view', () => {
  it('draws the diagram and offers to open it in Oak', async () => {
    await open(content(FLOW));
    await vi.waitFor(() => expect(mount).toHaveBeenCalledWith(expect.any(HTMLElement), FLOW, { animated: true, theme: 'light', background: 'solid', lang: 'en' }));
    const link = bar().querySelector('a');
    expect(link?.getAttribute('href')).toBe('/#/s/abc');
    expect(link?.target).toBe('_blank');
    expect(link?.rel).toBe('noopener');
    expect(document.querySelector('select')).toBeNull();
    expect(document.documentElement.lang).toBe('en');
  });

  it('changes the page in the same viewer, which plays the transition of the file, and keeps it when the theme changes', async () => {
    await open(content(PAGES));
    await vi.waitFor(() => expect(mount).toHaveBeenCalledWith(expect.anything(), PAGES, expect.objectContaining({ page: 'one' })));
    const select = document.querySelector('select');
    if (!select) throw new Error('no list of pages');
    expect([...select.options].map(({ text }) => text)).toEqual(['First', 'Second']);
    select.value = 'two';
    select.dispatchEvent(new Event('change'));
    expect(showPage).toHaveBeenLastCalledWith('two');
    expect(mount).toHaveBeenCalledOnce();
    dark.matches = true;
    dark.change();
    expect(mount).toHaveBeenLastCalledWith(expect.anything(), PAGES, expect.objectContaining({ page: 'two', theme: 'dark' }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('opens on the page of the address, and its link to Oak goes to the page that is shown', async () => {
    history.replaceState(null, '', '/e/abc?lang=en&page=two');
    await open(content(PAGES));
    await vi.waitFor(() => expect(mount).toHaveBeenCalledWith(expect.anything(), PAGES, expect.objectContaining({ page: 'two' })));
    const select = document.querySelector('select');
    if (!select) throw new Error('no list of pages');
    expect(select.value).toBe('two');
    expect(bar().querySelector('a')?.getAttribute('href')).toBe('/#/s/abc?page=two');
    select.value = 'one';
    select.dispatchEvent(new Event('change'));
    expect(bar().querySelector('a')?.getAttribute('href')).toBe('/#/s/abc?page=one');
  });

  it.each([404, 410])('says that the diagram is gone after a %i, with nothing to press', async (status) => {
    await open(failure(status));
    await vi.waitFor(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('no longer available'));
    expect(button()).toBeNull();
    expect(bar().hidden).toBe(true);
  });

  it('puts the link to Oak beside the message when there is no text, because a short frame hides the bar', async () => {
    await open(failure(409));
    await vi.waitFor(() => expect(document.querySelector('[role="alert"] a')?.getAttribute('href')).toBe('/#/s/abc'));
  });

  it.each([429, 500])('lets the person try again after a %i, and the focus stays on the button', async (status) => {
    await open(failure(status), failure(status), content(FLOW));
    await vi.waitFor(() => expect(button()).not.toBeNull());
    const first = button();
    first?.click();
    expect(document.querySelector('[role="status"]')).not.toBeNull();
    expect(document.activeElement).toBe(document.querySelector('main'));
    await vi.waitFor(() => expect(button()).not.toBeNull());
    expect(button()).not.toBe(first);
    await vi.waitFor(() => expect(document.activeElement).toBe(button()));
    button()?.click();
    await vi.waitFor(() => expect(mount).toHaveBeenCalledOnce());
  });
});

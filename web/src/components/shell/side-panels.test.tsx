// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useComments } from '../../store/comments';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { liveFile, setupDom } from '../../test/setup-dom';
import { useDataPanel } from '../data/store';
import { useMotionPanel } from '../motion/store';
import { useStylesPanel } from '../styles/store';
import { ActionButton } from '../ui/Isle';
import { ActionsProvider, useActions } from './actions/catalog';
import { LookPanels } from './LookPanels';
import { closeSide, closeSidePanels, isLookTab, keepSidePanel, openKeptPanel, openSidePanel, toggleProperties, useSidePanel, type SidePanel } from './side-panels';

setupDom();

vi.mock('../styles/StylesPanel', () => ({ StylesPanel: () => <p>los estilos</p> }));
vi.mock('../motion/MotionPanel', () => ({ MotionPanel: () => <p>las animaciones</p> }));
vi.mock('../data/DataPanel', () => ({ DataPanel: () => <p>los datos</p> }));

function Side() {
  const open = useSidePanel();
  return (
    <>
      <output>{open ?? 'properties'}</output>
      {isLookTab(open) && <LookPanels tab={open} />}
    </>
  );
}
const StylesButton = () => <ActionButton action={useActions().styles} />;
const open = (): string | null => screen.getByRole('status').textContent;
const tab = (name: string): HTMLElement => screen.getByRole('tab', { name });

afterEach(() => void closeSidePanels());

describe('the panels of the right column', () => {
  it('only one is open, however it was opened', () => {
    const all: readonly SidePanel[] = ['comments', 'animation', 'styles', 'motions', 'data'];
    const stores = { comments: useComments, styles: useStylesPanel, motions: useMotionPanel, data: useDataPanel };
    for (const first of all)
      for (const then of all) {
        openSidePanel(first);
        openSidePanel(then);
        const { unmount } = render(<Side />);
        expect(open(), `${first}, ${then}`).toBe(then);
        for (const [name, store] of Object.entries(stores)) expect(store.getState().open, `${first}, ${then}: ${name}`).toBe(name === then);
        unmount();
      }
    expect(closeSidePanels()).toBe(true);
    expect(closeSidePanels()).toBe(false);
  });

  it('one button opens the styles, and the tabs go to the animations and the data', async () => {
    useUi.getState().setViewport(1440, 900);
    useWorkspace.setState({ files: [liveFile('a.oak', 'flow', 'oak')], current: 'a.oak' });
    render(
      <ActionsProvider>
        <StylesButton />
        <Side />
      </ActionsProvider>,
    );
    const button = screen.getByRole('button', { name: 'Biblioteca' });
    await userEvent.click(button);
    expect(await screen.findByText('los estilos')).toBeTruthy();
    await userEvent.click(tab('Animaciones'));
    expect(await screen.findByText('las animaciones')).toBeTruthy();
    expect(document.activeElement).toBe(tab('Animaciones'));
    expect(button.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(button);
    expect(open()).toBe('properties');
    expect(useUi.getState().showSide).toBe(false);
  });

  it('the arrows go from tab to tab, and round', async () => {
    openSidePanel('styles');
    render(<Side />);
    tab('Estilos').focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(open()).toBe('motions');
    expect(document.activeElement).toBe(tab('Animaciones'));
    await userEvent.keyboard('{End}');
    expect(open()).toBe('packages');
    await userEvent.keyboard('{ArrowRight}');
    expect(open()).toBe('styles');
    await userEvent.keyboard('{ArrowLeft}');
    expect(open()).toBe('packages');
    expect(screen.getAllByRole('tab').map((t) => t.tabIndex)).toEqual([-1, -1, -1, -1, -1, 0]);
    expect(screen.getByRole('tabpanel', { name: 'Paquetes' })).toBeTruthy();
  });

  it('there are six tabs, and the step that asks for a type has the header for itself', () => {
    openSidePanel('data');
    render(<Side />);
    expect(screen.getByRole('tablist', { name: 'Biblioteca' })).toBeTruthy();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Estilos', 'Animaciones', 'Datos', 'Constantes', 'Plantillas', 'Paquetes']);
    act(() => useDataPanel.getState().setAdding(true));
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('tabpanel', { name: 'Datos' })).toBeTruthy();
    act(() => useDataPanel.getState().setAdding(false));
    expect(screen.getAllByRole('tab')).toHaveLength(6);
  });
});

describe('the card of the right', () => {
  const shown = (): boolean => useUi.getState().showSide;
  const phone = (): void => useUi.getState().setViewport(390, 664);

  it('opens with a panel and closes with the last one', () => {
    expect(shown()).toBe(false);
    openSidePanel('comments');
    expect(shown()).toBe(true);
    openSidePanel('data');
    expect(shown()).toBe(true);
    useDataPanel.getState().setOpen(false);
    expect(shown()).toBe(false);
  });

  it('toggleProperties shows the properties, puts them in the place of a panel, and hides them', () => {
    toggleProperties();
    expect(shown()).toBe(true);
    toggleProperties();
    expect(shown()).toBe(false);
    openSidePanel('comments');
    toggleProperties();
    expect(useComments.getState().open).toBe(false);
    expect(shown()).toBe(true);
  });

  it('closeSide hides it, whatever it has', () => {
    for (const open of [toggleProperties, () => openSidePanel('styles')]) {
      open();
      expect(shown()).toBe(true);
      closeSide();
      expect(shown()).toBe(false);
      expect(useStylesPanel.getState().open).toBe(false);
    }
  });

  it('on a phone there is one sheet: a panel takes the place of the palette', () => {
    phone();
    useUi.getState().togglePalette();
    expect(useUi.getState().drawer).toBe('palette');
    openSidePanel('comments');
    expect(useUi.getState()).toMatchObject({ drawer: undefined, showSide: true });
  });

  it('on a phone the palette closes the panel whose place it takes', () => {
    useUi.setState({ viewport: 390, viewportHeight: 800 });
    openSidePanel('comments');
    useUi.getState().togglePalette();
    expect(useUi.getState()).toMatchObject({ showSide: false, drawer: 'palette' });
    expect(useComments.getState().open).toBe(false);
  });

  it('the panel of before a reload opens again, once', () => {
    openSidePanel('motions');
    keepSidePanel();
    closeSide();
    openKeptPanel();
    expect(useMotionPanel.getState().open).toBe(true);
    closeSide();
    openKeptPanel();
    expect(shown()).toBe(false);
  });

  it.each([
    ['packets', 'packet'],
    ['bodies', 'body'],
  ])('the panel «%s» of before the data were together opens them with its kind', (kept, kind) => {
    sessionStorage.setItem('oak-kept-panel', kept);
    openKeptPanel();
    expect(useDataPanel.getState()).toMatchObject({ open: true, kind });
  });

  it('a reload of the page keeps the panel, but does not put it over the drawing of a phone', () => {
    openSidePanel('comments');
    window.dispatchEvent(new Event('pagehide'));
    closeSide();
    openKeptPanel();
    expect(useComments.getState().open).toBe(true);
    window.dispatchEvent(new Event('pagehide'));
    closeSide();
    useUi.setState({ viewport: 390, viewportHeight: 800 });
    openKeptPanel();
    expect(useComments.getState().open).toBe(false);
  });
});

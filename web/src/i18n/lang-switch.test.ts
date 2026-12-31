// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDoc } from '../store/doc';
import { useUi } from '../store/ui';
import { useDataPanel } from '../components/data/store';
import { closeSidePanels, openKeptPanel, openSidePanel } from '../components/shell/side-panels';
import * as detect from './detect';
import { langSwitch } from './lang-switch';

afterEach(() => {
  vi.restoreAllMocks();
  useDoc.setState({ saveState: 'saved' });
});

describe('langSwitch', () => {
  it('goes from Spanish to English', async () => {
    const go = vi.spyOn(detect, 'switchLang').mockImplementation(() => undefined);
    const { label, change } = langSwitch();
    expect(label).toBe('Switch to English');
    change();
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith('en'));
  });

  it('says before that nothing can be undone after it, and goes when the person agrees', async () => {
    const go = vi.spyOn(detect, 'switchLang').mockImplementation(() => undefined);
    useDoc.setState({ past: ['{}'] });
    langSwitch().change();
    expect(useUi.getState().toast).toMatch(/ya no podrás deshacer/);
    expect(go).not.toHaveBeenCalled();
    useUi.getState().toastAction?.run();
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith('en'));
    useDoc.setState({ past: [] });
  });

  it('brings back the open panel, once', async () => {
    const go = vi.spyOn(detect, 'switchLang').mockImplementation(() => undefined);
    openSidePanel('data');
    langSwitch().change();
    await vi.waitFor(() => expect(go).toHaveBeenCalled());
    // The language change loads the page again.
    window.dispatchEvent(new Event('pagehide'));
    closeSidePanels();
    openKeptPanel();
    expect(useDataPanel.getState().open).toBe(true);
    closeSidePanels();
    openKeptPanel();
    expect(useDataPanel.getState().open).toBe(false);
  });

  it('stays, and says why, while the changes cannot be saved', async () => {
    const go = vi.spyOn(detect, 'switchLang').mockImplementation(() => undefined);
    const persist = vi.fn(() => Promise.resolve());
    useDoc.setState({ saveState: 'error', persist });
    langSwitch().change();
    await vi.waitFor(() => expect(useUi.getState().toast).toMatch(/Guarda tus cambios/));
    expect(persist).toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });
});

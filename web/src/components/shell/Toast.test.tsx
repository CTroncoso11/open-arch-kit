// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { liveFile, setupDom } from '../../test/setup-dom';
import { Toast } from './Toast';

setupDom();

const toast = (): HTMLElement => screen.getByRole('status');

describe('Toast', () => {
  beforeEach(() => {
    useWorkspace.setState({ files: [liveFile('a.oak', 'flow', 'oak')], current: 'a.oak' });
    useUi.setState({ viewport: 390, viewportHeight: 664 });
    render(<Toast />);
  });

  it('goes over the dock, and with a panel open on a phone in the place of the name', () => {
    act(() => useUi.getState().notify('Copiado'));
    expect(toast().style).toMatchObject({ top: '', bottom: '148px' });
    act(() => useUi.getState().setSide(true));
    expect(toast().style).toMatchObject({ top: '12px', left: '10px', bottom: '' });
    act(() => useUi.getState().setViewport(1440, 900));
    expect(toast().style.top).toBe('');
  });

  it('says with a glyph and a colour that it went well or badly', () => {
    act(() => useUi.getState().notify('Copiado'));
    expect(toast().querySelector('svg')).toBeNull();
    act(() => useUi.getState().notify('Salió 201', 'good'));
    expect(toast().className).toContain('text-ok-ink');
    expect(toast().querySelector('svg')).not.toBeNull();
    act(() => useUi.getState().notify('Salió 500', 'bad'));
    expect(toast().className).toContain('text-risk');
  });
});

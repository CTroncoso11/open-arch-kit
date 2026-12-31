// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBuild } from '../../store/build';
import { useWorkspace } from '../../store/workspace';
import { useMode } from '../../sync/mode';
import { json, liveFile, setupDom, stubFetch } from '../../test/setup-dom';
import { NoticeSlot } from './isles/places';
import { UpdateNotice } from './UpdateNotice';

setupDom();

const look = async (): Promise<void> => {
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
};

afterEach(() => {
  vi.useRealTimers();
  useMode.setState({ mode: undefined });
  useBuild.setState({ isOutdated: false });
});

describe('the notice of a new version of the page', () => {
  it('comes when the server serves another build than the first one, in the stack of the open diagram', async () => {
    let build = 'uno';
    const calls = stubFetch(() => json({ mode: 'cloud', build }));
    useMode.setState({ mode: 'cloud' });
    useWorkspace.setState({ files: [liveFile('a.json', 'flow', 'json')], current: 'a.json' });
    render(
      <>
        <div data-testid="stack">
          <NoticeSlot />
        </div>
        <UpdateNotice />
      </>,
    );
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    await look();
    expect(screen.queryByRole('status')).toBeNull();
    build = 'dos';
    await look();
    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('Hay una versión nueva de Oak.');
    expect(screen.getByTestId('stack').contains(notice)).toBe(true);
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeTruthy();
  });

  it('says nothing with an answer without build', async () => {
    const calls = stubFetch(() => json({ mode: 'cloud', build: null }));
    render(<UpdateNotice />);
    await look();
    expect(calls).toEqual([]);
    act(() => useMode.setState({ mode: 'cloud' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    await look();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('comes in the editor of the files too, when its server starts again with another build', async () => {
    let build = 'one';
    const calls = stubFetch(() => json({ build }));
    useWorkspace.setState({ online: true });
    useMode.setState({ mode: 'files' });
    render(<UpdateNotice />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toContain('/api/build');
    build = 'two';
    act(() => useWorkspace.setState({ online: false }));
    expect(calls).toHaveLength(1);
    act(() => useWorkspace.setState({ online: true }));
    expect((await screen.findByRole('status')).textContent).toContain('Hay una versión nueva de Oak.');
  });

});

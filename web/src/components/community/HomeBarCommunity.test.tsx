// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useCloud } from '../cloud/state';
import { useMode } from '../../sync/mode';
import { IDLE_SYNC, useSync } from '../../sync/status';
import { useWorkspace } from '../../store/workspace';
import { setupDom } from '../../test/setup-dom';
import { HomeBar } from '../shell/isles/HomeBar';

setupDom();

beforeEach(() => {
  useMode.setState({ mode: 'cloud', google: true, guestDays: 7 });
  useCloud.setState({ user: null, current: undefined });
  useSync.setState(IDLE_SYNC);
  useWorkspace.setState({ online: true });
});

describe('the way into the community from the home bar', () => {
  it('has a button that goes to #/p in the collaborative home', () => {
    render(<HomeBar />);
    const link = screen.getByRole('link', { name: 'Comunidad' });
    expect(link.getAttribute('href')).toBe('#/p');
  });

  it('does not mix with the file mode where the hash is a file path', () => {
    useMode.setState({ mode: 'files' });
    render(<HomeBar />);
    expect(screen.queryByRole('link', { name: 'Comunidad' })).toBeNull();
  });
});

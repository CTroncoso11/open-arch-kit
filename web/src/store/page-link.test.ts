// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { docHash, parseRoute } from '../components/cloud/route';
import { useMode } from '../sync/mode';
import { useDoc } from './doc';
import { atPage, linkedFile, pageIn } from './page-address';
import { watchPageLink } from './page-link';

let stop: () => void;
const go = (hash: string): void => history.replaceState(null, '', `/${hash}`);
const follow = (hash: string): void => {
  go(hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};

beforeEach(() => {
  useMode.setState({ mode: 'cloud' });
  useDoc.setState({ file: 'd1.json', page: undefined });
  stop = watchPageLink();
});
afterEach(() => {
  stop();
  useDoc.setState({ file: undefined, page: undefined });
  go('');
});

describe('the page of an address', () => {
  it('is read and written, also with odd names', () => {
    expect(parseRoute(docHash('d 1', 'año/2 ?&'))).toEqual({ kind: 'doc', id: 'd 1', page: 'año/2 ?&' });
    expect(parseRoute('#/s/tok?page=dos')).toEqual({ kind: 'share', token: 'tok', page: 'dos' });
    expect(atPage('#/d/d1?page=uno', 'dos')).toBe('#/d/d1?page=dos');
    expect(atPage('#/d/d1?page=uno', undefined)).toBe('#/d/d1');
    expect(pageIn('#/d/d1?page=%E0%A4%A')).toBeUndefined();
    go('#docs/a.oak?page=dos');
    expect(linkedFile()).toBe('docs/a.oak');
  });

  it('follows the page on the canvas, with no step for the button Back', () => {
    go('#/d/d1');
    const steps = history.length;
    useDoc.getState().setPage('dos');
    expect(location.hash).toBe('#/d/d1?page=dos');
    useDoc.getState().setPage('uno');
    expect(location.hash).toBe('#/d/d1?page=uno');
    expect(history.length).toBe(steps);
  });

  it('a link to another page of the open document goes to it', () => {
    follow('#/d/d1?page=tres');
    expect(useDoc.getState().page).toBe('tres');
  });

  it('is left alone by another document and by a screen over this one', () => {
    follow('#/d/d2?page=tres');
    expect(useDoc.getState().page).toBeUndefined();
    go('#/p/ana/estilos?key=abc');
    useDoc.getState().setPage('dos');
    expect(location.hash).toBe('#/p/ana/estilos?key=abc');
  });

  it('is there for a local file too', () => {
    useMode.setState({ mode: 'files' });
    useDoc.setState({ file: 'docs/a.oak', page: undefined });
    go('#docs%2Fa.oak');
    useDoc.getState().setPage('dos');
    expect(location.hash).toBe('#docs%2Fa.oak?page=dos');
  });
});

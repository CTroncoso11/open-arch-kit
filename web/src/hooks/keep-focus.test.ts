// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keepFocus } from './keep-focus';

const get = (id: string): HTMLElement => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`no ${id}`);
  return el;
};
const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 60));
const focused = (): string => document.activeElement?.id || document.activeElement?.tagName || '';

describe('keepFocus', () => {
  let stop = (): void => undefined;
  beforeEach(() => {
    document.body.innerHTML = `
      <header><div id="tools"><button id="play" aria-haspopup="menu">Play</button></div></header>
      <aside id="panel"><div id="list"><button id="add">Add</button><input id="name"></div><button id="edit">Edit</button></aside>`;
    stop = keepFocus(document);
  });
  afterEach(() => {
    stop();
    document.body.innerHTML = '';
  });

  it('goes to the panel when the pressed control is taken out', async () => {
    get('add').focus();
    get('list').remove();
    await settled();
    expect(focused()).toBe('panel');
  });

  it('goes to the panel when the pressed control is disabled', async () => {
    get('edit').focus();
    get('edit').setAttribute('disabled', '');
    get('edit').blur();
    await settled();
    expect(focused()).toBe('panel');
  });

  it('goes back through a menu that is gone to the button of the menu', async () => {
    get('play').focus();
    get('tools').insertAdjacentHTML('beforeend', '<div role="menu" id="menu"><button id="item">Scene</button></div>');
    get('item').focus();
    get('menu').remove();
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog" id="player"><button id="close">Close</button></div>');
    get('close').focus();
    get('player').remove();
    await settled();
    expect(focused()).toBe('play');
  });

  it('goes to the button of the group that closed with the menu inside it', async () => {
    get('play').focus();
    get('tools').insertAdjacentHTML('beforeend', '<div id="more"><button id="scene" aria-haspopup="menu">Scene</button></div>');
    get('scene').focus();
    get('more').remove();
    await settled();
    expect(focused()).toBe('play');
  });

  it('goes back from a dialog to what opened it, or to the panel that had it', async () => {
    for (const [isGone, wanted] of [[false, 'edit'], [true, 'panel']] as const) {
      get('edit').focus();
      document.body.insertAdjacentHTML('beforeend', '<div role="dialog" id="player"><button id="close">Close</button></div>');
      get('close').focus();
      if (isGone) get('edit').remove();
      get('player').remove();
      await settled();
      expect(focused()).toBe(wanted);
    }
  });

  it('remembers what opened a dialog when the focus moved inside it because a control went away', async () => {
    get('edit').focus();
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog" id="player"><button id="close">Close</button></div>');
    get('close').focus();
    get('close').remove();
    await settled();
    expect(focused()).toBe('player');
    get('player').remove();
    await settled();
    expect(focused()).toBe('edit');
  });

  it('leaves the focus alone when a person lets it go, or when the field where they write goes away', async () => {
    get('add').focus();
    get('add').blur();
    await settled();
    get('list').append('x');
    await settled();
    expect(focused()).toBe('BODY');
    get('name').focus();
    get('list').remove();
    await settled();
    expect(focused()).toBe('BODY');
  });

  it('does not take it from what gets it first', async () => {
    get('add').focus();
    get('list').remove();
    get('edit').focus();
    await settled();
    expect(focused()).toBe('edit');
  });
});

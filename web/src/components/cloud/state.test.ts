// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { useUi } from '../../store/ui';
import { json, setupDom, stubFetch } from '../../test/setup-dom';
import { showLoginFailure, useCloud } from './state';

setupDom();

describe('a Google login that came back without a session', () => {
  it('says why once, in Spanish, and takes the reason out of the URL', async () => {
    history.replaceState(null, '', '/?login=cancelado#/');
    stubFetch(() => json({ error: 'Inicia sesión para continuar.' }, 401));
    await useCloud.getState().loadUser();
    expect(useUi.getState().notice).toEqual({ title: 'No se pudo entrar con Google', items: ['Cancelaste el acceso con Google.'] });
    expect([location.search, location.hash]).toEqual(['', '#/']);
  });

  it('an unknown reason gets the general message and other parameters stay', () => {
    history.replaceState(null, '', '/?x=1&login=raro');
    showLoginFailure();
    expect(useUi.getState().notice?.items).toEqual(['Google no completó el acceso. Vuelve a intentarlo.']);
    expect(location.search).toBe('?x=1');
  });

  it('goes away once the user gets in another way, and stays for a session that was already open', async () => {
    const guest = { id: 'u1', name: 'Invitado', kind: 'guest' };
    history.replaceState(null, '', '/?login=cancelado#/');
    let me: Response = json({ error: 'Inicia sesión para continuar.' }, 401);
    stubFetch(() => me);
    useCloud.setState({ user: undefined });
    await useCloud.getState().loadUser();
    expect(useUi.getState().notice?.items).toEqual(['Cancelaste el acceso con Google.']);
    me = json(guest);
    await useCloud.getState().loadUser();
    expect(useCloud.getState().user).toEqual(guest);
    expect(useUi.getState().notice).toBeUndefined();

    history.replaceState(null, '', '/?login=cancelado#/');
    me = json(guest);
    await useCloud.getState().loadUser();
    expect(useUi.getState().notice?.items).toEqual(['Cancelaste el acceso con Google.']);
    useUi.getState().showNotice(undefined);
  });

  it('says nothing without a reason', () => {
    showLoginFailure();
    expect(useUi.getState().notice).toBeUndefined();
  });
});

describe('daysLeft', () => {
  it('does not add a day when the clock of the visitor is behind', async () => {
    const { daysLeft } = await import('./state');
    const now = Date.parse('2026-12-22T10:00:00Z');
    const inHours = (hours: number): number => daysLeft(new Date(now + hours * 3_600_000).toISOString(), now);
    expect([inHours(7 * 24 + 0.5), inHours(7 * 24), inHours(6 * 24 + 12), inHours(5), inHours(-1)]).toEqual([7, 7, 7, 1, 0]);
  });
});

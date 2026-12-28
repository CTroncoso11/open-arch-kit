// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { setupDom } from '../../../test/setup-dom';
import { DOCK, useUi } from '../../../store/ui';
import { useDockHeight, useDockShape } from './dock-shape';
import { usePlayer } from './store';

setupDom();

const shapeAt = (width: number, height: number, panels: { showCode?: boolean; showSide?: boolean } = {}) => {
  useUi.setState({ viewport: width, viewportHeight: height, ...panels });
  return renderHook(useDockShape).result.current;
};

describe('the rows of the player', () => {
  beforeEach(() => usePlayer.getState().close());

  it.each([
    [1024, { showSide: true }],
    [1024, { showCode: true }],
    [1024, { showCode: true, showSide: true }],
    [1440, { showCode: true, showSide: true }],
  ])('has two on a desktop of %i with %o, inside of its room', (width, panels) => {
    const { rows, width: taken, extra } = shapeAt(width, 800, panels);
    expect(rows).toBe(2);
    expect(taken).toBeGreaterThan(400);
    expect(taken).toBeLessThanOrEqual(560);
    expect(extra).toBe(48);
  });

  it('has one when there is room, and on a phone that is on its side', () => {
    expect(shapeAt(1440, 900).rows).toBe(1);
    expect(shapeAt(1024, 700).rows).toBe(1);
    expect(shapeAt(700, 390).rows).toBe(1);
    expect(shapeAt(390, 664).rows).toBe(2);
  });

  it('makes the dock higher only while something plays', () => {
    useUi.setState({ viewport: 1024, viewportHeight: 700, showSide: true });
    const { result } = renderHook(useDockHeight);
    expect(result.current).toBe(DOCK);
    act(() => usePlayer.getState().play('build'));
    expect(result.current).toBe(DOCK + 48);
  });
});

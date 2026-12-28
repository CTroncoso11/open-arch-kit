// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { useUi } from '../../store/ui';
import { Morph } from './Morph';

setupDom();

const WIDTHS: Record<string, number> = { tools: 575, play: 856 };
/** What an animation makes the box measure while it runs. */
let middle: number | undefined;
const seen: Array<{ from: unknown; to: unknown }> = [];

afterEach(() => {
  middle = undefined;
  seen.length = 0;
  Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth');
  Reflect.deleteProperty(Element.prototype, 'animate');
});

it('goes to the size of its content also when the last change has not finished', () => {
  useUi.setState({ motion: 'full' });
  let notice = (): void => undefined;
  vi.stubGlobal('ResizeObserver', class {
    constructor(changed: () => void) {
      notice = changed;
    }
    observe = (): void => undefined;
    disconnect = (): void => undefined;
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return middle ?? WIDTHS[this.textContent] ?? 0;
    },
  });
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value(frames: Array<{ width: string }>) {
      seen.push({ from: frames[0]?.width, to: frames[1]?.width });
      return {
        cancel: () => {
          middle = undefined;
        },
      };
    },
  });

  const shown = render(<Morph view="tools">tools</Morph>);
  shown.rerender(<Morph view="play">play</Morph>);
  middle = 700;
  notice();
  shown.rerender(<Morph view="tools">tools</Morph>);
  expect(seen).toEqual([{ from: '575px', to: '856px' }, { from: '700px', to: '575px' }]);
});

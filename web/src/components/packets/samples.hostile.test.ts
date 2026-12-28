import { describe, expect, it } from 'vitest';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { FRAME_KEYS } from 'oak-format/engine/model/look/animated.js';
import { drawPacket, packetBox } from 'oak-format/engine/scene/packet.js';
import { motionSampleCss } from '../../../../src/scene/sample.ts';
import { HOSTILE_TEXTS, ICON, MARK, NOT_A_NUMBER, NOT_A_TEXT, ODD_TEXTS, PROTOTYPE_NAMES, PULSE, everything, withValue } from 'oak-format/engine/test-utils/hostile.js';
import { readMarkup } from '../../../../src/test-utils/markup.ts';
import { finalMotion } from '../motion/motions';
import { finalPacket, ownIconOf } from './packet-data';

/* The samples of the panels write CSS and markup in the page of the editor, from a file that another person may have left broken. */

const COLORS = { marca: '#c33c00' };
const VALUES: readonly unknown[] = [...HOSTILE_TEXTS, ...ODD_TEXTS, ...NOT_A_TEXT, ...NOT_A_NUMBER, ...PROTOTYPE_NAMES];
type Path = readonly (string | number)[];

const seen = (path: Path, value: unknown) => definitionsIn(withValue(everything(), path, value));

describe('the sample of an animation', () => {
  const css = (path: Path, value: unknown): string[] => Object.values(seen(path, value).motions ?? {}).map((motion) => motionSampleCss(finalMotion(motion, COLORS), 'muestra'));

  it('plays a good one', () => {
    expect(css(['motions', 'latido'], PULSE)[0]).toMatch(/^@keyframes muestra-0\{.*\.muestra/);
  });

  it.each([...FRAME_KEYS, 'ease', 'at'])('writes nothing of the person in the rules of the page: %s', (key) => {
    for (const value of VALUES) {
      for (const rules of css(['motions', 'latido', 'frames', 1, key], value)) expect(rules, `${key} = ${JSON.stringify(value)}`).not.toMatch(new RegExp(`${MARK}|marca|url\\(|@import|[<>]script|\\[object`));
    }
  });

  it('does not write a length that is a text', () => {
    for (const value of VALUES) for (const rules of css(['motions', 'latido', 'durationMs'], value)) expect(rules, JSON.stringify(value)).not.toContain(MARK);
  });
});

describe('the sample of a packet', () => {
  const drawn = (path: Path, value: unknown): string[] => {
    const { packets = {}, icons = {} } = seen(path, value);
    return Object.values(packets).map((packet) => {
      const final = finalPacket(packet, COLORS);
      packetBox(final);
      ownIconOf(icons, final.icon);
      return `<svg>${drawPacket(final, icons).whole}</svg>`;
    });
  };
  const GOOD = new Set(drawn(['packets', 'pedido', 'label'], 'Pedido').concat(drawn(['packets', 'pedido', 'shape'], 'none'), drawn(['packets', 'pedido', 'icon'], 'own:caja')).flatMap((markup) => [...readMarkup(markup).elements]));

  it.each(['label', 'icon', 'color', 'textColor', 'size', 'shape', 'trail'])('is only a drawing: %s', (key) => {
    for (const value of VALUES) {
      for (const markup of drawn(['packets', 'pedido', key], value)) {
        const { problem, attributes } = readMarkup(markup);
        const what = `${key} = ${JSON.stringify(value)}: ${markup.slice(0, 300)}`;
        expect(problem, what).toBeUndefined();
        for (const [place, values] of attributes) for (const one of values) expect(`${place} ${one}`, what).not.toMatch(new RegExp(`${MARK}|@on|javascript|NaN|undefined|\\[object`));
      }
    }
  });

  it('has no more kinds of elements for a hostile text', () => {
    for (const value of HOSTILE_TEXTS) for (const markup of drawn(['packets', 'pedido', 'label'], value)) for (const element of readMarkup(markup).elements) expect(GOOD, value).toContain(element);
  });

  it('is drawn with an own icon that is not there, or that is not an icon', () => {
    for (const value of [ICON, ...HOSTILE_TEXTS, '<svg><script>x9y</script></svg>']) for (const markup of drawn(['icons', 'caja'], value)) expect(readMarkup(markup).problem, value).toBeUndefined();
  });
});

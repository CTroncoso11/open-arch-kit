import { describe, expect, it } from 'vitest';
import { PACKET_SHAPES } from 'oak-format/engine/model/kinds.js';
import { momentsOf } from 'oak-format/engine/scene/packets.js';
import { drawPacket, packetBox } from 'oak-format/engine/scene/packet.js';
import { motionSampleCss } from './sample.js';

describe('a packet', () => {
  it('has a drawing for each shape', () => {
    const drawings = PACKET_SHAPES.map((shape) => drawPacket({ shape, icon: 'db', size: 20 }).figure);
    expect(new Set(drawings).size).toBe(PACKET_SHAPES.length);
    for (const figure of drawings) expect(figure).not.toMatch(/NaN|undefined/);
  });

  it('is a circle when it would have nothing to show', () => {
    expect(drawPacket({ shape: 'none' }).whole).toContain('<circle');
    expect(drawPacket({ shape: 'none', icon: 'db' }).whole).not.toContain('<circle');
  });

  it('writes with ink that reads over its colour, inside a pill and over the others', () => {
    expect(drawPacket({ shape: 'pill', label: 'Hi', color: '#ffee00' }).whole).toContain('fill:#1e1a16');
    expect(drawPacket({ shape: 'pill', label: 'Hi', color: '#112233' }).whole).toContain('fill:#ffffff');
    expect(packetBox({ label: 'a long text', size: 10 }).width).toBeGreaterThan(packetBox({ size: 10 }).width);
    expect(packetBox({ shape: 'pill', label: 'a long text', size: 10 }).height).toBeLessThan(packetBox({ label: 'a long text', size: 10 }).height);
  });

  it('takes a short text inside its figure, and one that does not fit over it', () => {
    const inside = drawPacket({ shape: 'hexagon', label: '$', color: '#b7791f', size: 26 }).whole;
    expect(inside).not.toContain('paint-order');
    expect(packetBox({ shape: 'hexagon', label: '$', size: 26 })).toEqual(packetBox({ shape: 'hexagon', size: 26 }));
    for (const packet of [{ label: 'Pedido', size: 26 }, { label: '$', size: 26, icon: 'db' }, { label: '$', size: 8 }]) expect(drawPacket(packet).whole).toContain('paint-order');
  });

  it('does not let a text out of its place', () => {
    expect(drawPacket({ label: '<b>"&' }).whole).toContain('&lt;b&gt;&quot;&amp;');
  });
});

describe('the moments of a trip', () => {
  const straight = [{ x: 0, y: 0, at: 0 }, { x: 100, y: 0, at: 1 }];

  it('are two on a straight line at the same speed, and more with a curve', () => {
    expect(momentsOf(straight, 'linear')).toEqual([{ time: 0, x: 0, y: 0 }, { time: 1, x: 100, y: 0 }]);
    expect(momentsOf(straight, 'smooth').length).toBeGreaterThan(4);
  });

  it('go through the corners', () => {
    const moments = momentsOf([{ x: 0, y: 0, at: 0 }, { x: 50, y: 0, at: 0.5 }, { x: 50, y: 50, at: 1 }], 'linear');
    expect(moments).toEqual([{ time: 0, x: 0, y: 0 }, { time: 0.5, x: 50, y: 0 }, { time: 1, x: 50, y: 50 }]);
  });

  it('go past the end when the curve does', () => {
    expect(Math.max(...momentsOf(straight, 'back').map(({ x }) => x))).toBeGreaterThan(100);
  });
});

describe('the sample of an animation', () => {
  it('moves the box and what is in it, without end', () => {
    const css = motionSampleCss({ durationMs: 900, frames: [{ at: 50, scale: 1.2, fill: '#ff0000', textColor: '#ffffff', weight: 'thick' }] }, 'demo');
    expect(css).toMatch(/\.demo\{[^}]*animation:demo-0 900ms linear infinite both\}/);
    expect(css).toMatch(/\.demo>rect\{animation:demo-1 900ms linear infinite both,demo-2 /);
    expect(css).toMatch(/\.demo>text\{animation:/);
    expect(css).not.toMatch(/thick|undefined|NaN/);
  });

  it('has no rules for what does not change', () => {
    expect(motionSampleCss({ durationMs: 900, frames: [{ at: 50, scale: 1 }] }, 'demo')).toBe('');
  });
});

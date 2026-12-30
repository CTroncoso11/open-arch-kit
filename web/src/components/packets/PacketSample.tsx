import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import { iconSymbols } from 'oak-format/engine/icons.js';
import { ownIconSymbol, readOwnIcon } from 'oak-format/engine/model/icons/own-svg.js';
import type { PacketDefinition } from 'oak-format/engine/model/scene/data.js';
import { drawPacket, packetBox, type PacketDrawing } from 'oak-format/engine/scene/packet.js';
import { TRAIL, TRAIL_MS } from 'oak-format/engine/scene/packets.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { useInSight } from '../../hooks/useInSight';
import { bringIcon } from './icon-file';
import { finalPacket, ownIconOf, type OwnIcons } from './packet-data';
import type { Point } from 'oak-format/engine/model/model.js';

interface PacketLook {
  packet: PacketDefinition;
  colors: Definitions['colors'];
  icons: OwnIcons;
}

/** What a packet takes from the theme of a drawing, which the page of the editor does not have. */
const THEME = { '--accent': '#c33c00', '--paper': '#fff', '--ink': '#1e1a16', fontFamily: 'Lato,"Segoe UI",Arial,sans-serif' } as CSSProperties;

/** Draws again when the file with the icon arrives: those of a library, a brand or a cloud are not in the page. */
function useIconFile(name: string | undefined): void {
  const [, setLoads] = useState(0);
  useEffect(() => {
    const coming = name === undefined ? undefined : bringIcon(name);
    if (!coming) return;
    let isShown = true;
    coming.then(
      () => isShown && setLoads((n) => n + 1),
      () => undefined,
    );
    return () => {
      isShown = false;
    };
  }, [name]);
}

/** A packet as the drawing makes it, with the symbols of its icon; the sprite of the editor brings those of Oak. */
function usePacketDrawing({ packet, colors, icons }: PacketLook): PacketDrawing & { defs: string } {
  useIconFile(packet.icon);
  const drawn = drawPacket(finalPacket(packet, colors), icons);
  const own = ownIconOf(icons, packet.icon);
  const reading = own === undefined ? undefined : readOwnIcon(own);
  return { ...drawn, defs: iconSymbols(drawn.whole) + (reading?.ok ? ownIconSymbol(reading.icon) : '') };
}

const STAGE = { width: 280, box: 34, minHeight: 72, margin: 8 } as const;
const TRIP_MS = 2400;
/** The widest half of a packet that still leaves it room to move. */
const HALF_MAX = 60;
/** What follows it, the last one first so that the others are over it. */
const FOLLOWERS = TRAIL.map((look, i) => ({ ...look, lateMs: TRAIL_MS * (i + 1) })).reverse();
/** How fast it goes in the middle of its way, which is where it waits. */
const REST_PX_PER_MS = 0.25;

interface TravelProps {
  /** The class of who travels; its keyframes have the same name. */
  trip: string;
  drawing: PacketDrawing;
  hasTrail: boolean;
  /** Where it waits. */
  rest: Point;
}

/** The packet on its way, with its trail. */
function Travel({ trip, drawing: { figure, whole }, hasTrail, rest }: TravelProps): ReactNode {
  const traveller = (lateMs = 0) => ({ className: trip, transform: `translate(${rest.x - lateMs * REST_PX_PER_MS} ${rest.y})`, style: { animationDelay: `${lateMs}ms` } });
  return (
    <>
      {hasTrail &&
        FOLLOWERS.map(({ lateMs, opacity, scale }) => (
          <g key={lateMs} data-trail opacity={opacity} {...traveller(lateMs)}>
            <g transform={`scale(${scale})`} dangerouslySetInnerHTML={{ __html: figure }} />
          </g>
        ))}
      <g {...traveller()} dangerouslySetInnerHTML={{ __html: whole }} />
    </>
  );
}

/** `start` and `end` are the rules of the first and of the last moment of each trip. */
const tripCss = (trip: string, start: string, end: string): string =>
  `@keyframes ${trip}{0%{${start}}75%,100%{${end}}}.${trip}{animation:${trip} ${TRIP_MS}ms cubic-bezier(.645,.045,.355,1) infinite both}`;

const SMALL = { width: 64, height: 28, size: 16, reach: 42 } as const;

/** A small packet that crosses its box without end: its shape, its colour, its icon and its trail, always at the same size. */
export function PacketSample({ packet, colors, icons }: PacketLook) {
  const trip = `oak-pass-${useId().replace(/\W/g, '')}`;
  const { ref, playing } = useInSight<SVGSVGElement>();
  const { label: _label, ...rest } = packet;
  const { width, height, size, reach } = SMALL;
  const { defs, ...drawing } = usePacketDrawing({ packet: { ...rest, size }, colors, icons });
  return (
    <svg ref={ref} viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`} aria-hidden data-moving={playing} style={THEME} className="h-7 w-16 flex-none overflow-hidden rounded-sm border border-line bg-[#fff]">
      {playing && <style>{tripCss(trip, `transform:translate(${-reach}px,0)`, `transform:translate(${reach}px,0)`)}</style>}
      <defs dangerouslySetInnerHTML={{ __html: defs }} />
      <path d={`M${-width / 2} 0H${width / 2}`} stroke="#c9a68c" strokeWidth="1.2" fill="none" />
      <Travel trip={trip} drawing={drawing} hasTrail={packet.trail === true} rest={{ x: 0, y: 0 }} />
    </svg>
  );
}

/** A packet that goes from one box to another without end, at its real size; it waits in the middle for who asked for less movement. */
export function PacketStage({ name, ...look }: PacketLook & { name: string }) {
  const trip = `oak-trip-${useId().replace(/\W/g, '')}`;
  const { ref, playing } = useInSight<SVGSVGElement>();
  const { defs, ...drawing } = usePacketDrawing(look);
  const area = packetBox(look.packet);
  const { width, box, minHeight, margin } = STAGE;
  const height = Math.max(minHeight, area.height + 2 * margin);
  const y = (height - area.height) / 2 - area.y;
  const start = box + margin + Math.min(HALF_MAX, area.width / 2);
  return (
    <svg ref={ref} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={name} data-moving={playing} style={THEME} className="block w-full rounded-[13px] bg-[#fff]">
      {playing && <style>{tripCss(trip, `transform:translate(${start}px,${y}px)`, `transform:translate(${width - start}px,${y}px)`)}</style>}
      <defs dangerouslySetInnerHTML={{ __html: defs }} />
      <path d={`M${box} ${y}H${width - box}`} stroke="#8a7f73" strokeWidth="1.4" fill="none" />
      {[margin, width - box].map((x) => (
        <rect key={x} x={x} y={y - 13} width={box - margin} height="26" rx="4" fill="#faf6f1" stroke="#8a7f73" strokeWidth="1.25" />
      ))}
      <Travel trip={trip} drawing={drawing} hasTrail={look.packet.trail === true} rest={{ x: width / 2, y }} />
    </svg>
  );
}

import { useId } from 'react';
import { SHADOWS as SHADOW_NAMES } from 'oak-format/engine/model/kinds.js';
import { GRADIENT_ANGLE } from 'oak-format/engine/model/limits.js';
import { SHADOW_DETAILS, isDash } from 'oak-format/engine/model/look/table.js';
import type { Json } from 'oak-format/engine/model/model.js';
import { paintOf } from 'oak-format/engine/model/look/resolve.js';
import { shadowFilter, shadowPaint } from 'oak-format/engine/render/shadow.js';
import type { Definitions, StyleRule } from 'oak-format/engine/specs/look.js';

const INK = '#3a332c';
const CAST = '#1e1a16';
const DASHES: Readonly<Record<string, string>> = { dashed: '4 3', dotted: '0.1 3' };
const WIDTHS: Readonly<Record<string, number>> = { thin: 1, normal: 1.6, thick: 2.6 };
const FONTS: Readonly<Record<string, string>> = { serif: 'Georgia, serif', mono: 'Consolas, monospace', hand: '"Segoe Print", cursive' };
const SHADOWS: Readonly<Record<string, string>> = {
  soft: 'drop-shadow(0 1px 1px rgb(30 26 22 / .4))',
  deep: 'drop-shadow(0 2.5px 2px rgb(30 26 22 / .55))',
  hard: 'drop-shadow(2px 2px 0 rgb(30 26 22))',
};
const BOX_KEYS = ['fill', 'fillTo', 'fillAngle', 'stroke', 'radius', 'textColor', 'font', 'fontSize', 'align', 'valign', 'shadow', ...SHADOW_DETAILS] as const;
const LINE_KEYS = ['color', 'route', 'start', 'end', 'headSize', 'motion', 'speed', 'travel', 'carry', 'every'] as const;
/** The sample is about this many times smaller than a box of a drawing. */
const SMALLER = 3;
const RADIUS = 3;
const RADIUS_MAX = 9;

const oneOf = <T,>(options: Readonly<Record<string, T>>, v: Json | undefined): T | undefined => (typeof v === 'string' && Object.hasOwn(options, v) ? options[v] : undefined);

const num = (v: Json | undefined): number | undefined => (typeof v === 'number' ? v : undefined);

/** The shadow of a style that sets it by its numbers, as small as the sample. Its usual colour is of the theme of the drawing, which does not reach here. */
function ownShadow(rule: StyleRule, color = CAST): string | undefined {
  const paint = shadowPaint({
    shadow: SHADOW_NAMES.find((name) => name === rule.shadow),
    shadowColor: color,
    shadowX: num(rule.shadowX),
    shadowY: num(rule.shadowY),
    shadowBlur: num(rule.shadowBlur),
    shadowOpacity: num(rule.shadowOpacity),
  });
  return paint && shadowFilter({ ...paint, x: paint.x / SMALLER, y: paint.y / SMALLER, blur: paint.blur / SMALLER });
}

/** The gradient of a body, in the direction of `angle`. */
function Gradient({ id, from, to, angle }: { id: string; from: string; to: string; angle: number }) {
  return (
    <linearGradient id={id} gradientTransform={`rotate(${angle} .5 .5)`}>
      <stop offset="0" stopColor={from} />
      <stop offset="1" stopColor={to} />
    </linearGradient>
  );
}

interface StyleSampleProps {
  selector: string;
  rule: StyleRule;
  colors: Definitions['colors'];
}

/** A small drawing of a style on paper: a box, or a line when it only says how lines look. */
export function StyleSample({ selector, rule, colors }: StyleSampleProps) {
  const gradient = useId();
  const paint = (key: string): string | undefined => {
    const value = rule[key];
    return typeof value === 'string' ? paintOf('fill', value, colors) : undefined;
  };
  const has = (keys: readonly string[]): boolean => keys.some((key) => rule[key] !== undefined);
  const isLine = selector === 'edge' || (selector.startsWith('.') && !has(BOX_KEYS) && has(LINE_KEYS));
  const width = typeof rule.weight === 'number' ? Math.min(6, Math.max(0.8, rule.weight)) : (oneOf(WIDTHS, rule.weight) ?? 1.6);
  const color = paint('color') ?? INK;
  const dash = isDash(rule.dash) ? rule.dash.map((part) => part / 2).join(' ') : undefined;
  const stroke = { strokeWidth: width, strokeDasharray: dash ?? oneOf(DASHES, rule.line), strokeLinecap: dash === undefined ? ('round' as const) : ('butt' as const) };
  const fill = paint('fill') ?? (rule.fill === true ? `${color}33` : '#fff');
  const fillTo = paint('fillTo');
  const shadow = SHADOW_DETAILS.some((key) => rule[key] !== undefined) ? ownShadow(rule, paint('shadowColor')) : oneOf(SHADOWS, rule.shadow);
  const radius = num(rule.radius);
  return (
    <svg viewBox="0 0 44 28" aria-hidden className="h-7 w-11 flex-none rounded-sm border border-line bg-[#fff]">
      <g opacity={typeof rule.opacity === 'number' ? rule.opacity : undefined}>
        {isLine ? (
          <path d={rule.route === 'straight' ? 'M6 21L38 7' : rule.route === 'curved' ? 'M6 21C24 21 20 7 38 7' : 'M6 21H22V7H38'} fill="none" stroke={color} strokeLinejoin="round" {...stroke} />
        ) : (
          <>
            {fillTo !== undefined && <Gradient id={gradient} from={fill} to={fillTo} angle={num(rule.fillAngle) ?? GRADIENT_ANGLE} />}
            <rect
              x="6"
              y="5"
              width="32"
              height="18"
              rx={radius === undefined ? RADIUS : Math.min(RADIUS_MAX, radius / 2)}
              fill={fillTo === undefined ? fill : `url(#${gradient})`}
              stroke={paint('stroke') ?? color}
              {...stroke}
              style={{ filter: shadow }}
            />
            <text x="22" y="18" textAnchor="middle" fontSize="11" fontWeight="700" fontFamily={oneOf(FONTS, rule.font)} fill={paint('textColor') ?? INK}>
              Aa
            </text>
          </>
        )}
      </g>
    </svg>
  );
}

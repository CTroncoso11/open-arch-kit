import { caretPoint, type TextMetrics } from './caret';

export const CARD_GAP = 6;

interface Beside {
  area: HTMLTextAreaElement;
  mirror: HTMLElement;
  metrics: TextMetrics;
  /** The word that the card is for. */
  from: number;
  /** How far before the word the card starts. */
  lead: number;
  /** It covers its word before it is lower than this. */
  heightMin: number;
}

/** Puts a card under a word of the text, or over it when there is more room. False when the word is out of sight. */
export function placeCard(card: HTMLElement, { area, mirror, metrics, from, lead, heightMin }: Beside): boolean {
  const { clientWidth, clientHeight } = area;
  const { x, y } = caretPoint(mirror, area, from, metrics);
  if (clientHeight > 0 && (y + metrics.line < 0 || y > clientHeight)) return false;
  card.style.maxHeight = '';
  const { offsetWidth, offsetHeight } = card;
  const under = y + metrics.line + CARD_GAP;
  const rooms = { under: clientHeight - under - CARD_GAP, over: y - 2 * CARD_GAP };
  const isUnder = offsetHeight <= rooms.under || rooms.under >= rooms.over;
  const height = Math.min(offsetHeight, Math.max(heightMin, isUnder ? rooms.under : rooms.over));
  card.style.maxHeight = `${height}px`;
  card.style.left = `${Math.max(CARD_GAP, Math.min(x - lead, clientWidth - offsetWidth - CARD_GAP))}px`;
  card.style.top = `${isUnder ? under : y - height - CARD_GAP}px`;
  return true;
}

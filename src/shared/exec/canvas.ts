/**
 * Where things are on the thought canvas: which segment a card is in, and where
 * a new card or segment fits. Pure geometry, so the screen and the tests share one rule.
 */

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Box = Point & Size;
/** A card as the rules see it. Its height is its text's; a card not drawn yet has none. */
export type PlacedThought = Point & { id: string; segmentId: string | null; height?: number };

export const CARD_WIDTH = 240;
/** A card of two lines: what a card is taken to be until it has been drawn. */
export const CARD_HEIGHT = 76;
/** The strip at the top of a segment that its title is on: no loose card may start out over it. */
export const TITLE_BAR = 52;
const GAP = 24;

export const centreOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

const holds = (box: Box, point: Point): boolean => point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height;

export const cardBox = (card: Point & { height?: number }): Box => ({ x: card.x, y: card.y, width: CARD_WIDTH, height: card.height ?? CARD_HEIGHT });

/** The segment that holds the middle of the card; the smaller one when two overlap; null when none does. */
export function segmentAt<T extends Box>(card: Point & { height?: number }, segments: readonly T[]): T | null {
  const middle = centreOf(cardBox(card));
  return segments.filter((segment) => holds(segment, middle)).reduce<T | null>((best, segment) => (best && best.width * best.height <= segment.width * segment.height ? best : segment), null);
}

/**
 * After a segment was added, moved or resized: the cards whose segment changes.
 * It takes in loose cards it now covers and lets go of its own that it no longer
 * does. Another segment's cards stay where they belong until they are dragged.
 */
export function resettle(segmentId: string, cards: readonly PlacedThought[], segments: readonly (Box & { id: string })[]): { id: string; segmentId: string | null }[] {
  return cards
    .filter((card) => card.segmentId === null || card.segmentId === segmentId)
    .map((card) => ({ id: card.id, was: card.segmentId, segmentId: segmentAt(card, segments)?.id ?? null }))
    .filter((card) => card.segmentId !== card.was)
    .map(({ id, segmentId: next }) => ({ id, segmentId: next }));
}

const clash = (a: Box, b: Box): boolean => a.x < b.x + b.width + GAP && b.x < a.x + a.width + GAP && a.y < b.y + b.height + GAP && b.y < a.y + a.height + GAP;

/** The top left corner of a box of this size as near to the point as it goes without covering anything taken. */
export function freeSpot(point: Point, size: Size, taken: readonly Box[]): Point {
  const at = (column: number, row: number): Point => ({
    x: point.x - size.width / 2 + column * (size.width + GAP),
    y: point.y - size.height / 2 + row * (size.height + GAP),
  });
  const far = (spot: Point) => Math.hypot(spot.x + size.width / 2 - point.x, spot.y + size.height / 2 - point.y);
  // Rings of ever wider reach; taken boxes can fill only so many of them.
  for (let reach = 0; reach <= taken.length + 1; reach += 1) {
    const ring: Point[] = [];
    for (let column = -reach; column <= reach; column += 1) for (let row = -reach; row <= reach; row += 1) ring.push(at(column, row));
    const free = ring.filter((spot) => !taken.some((other) => clash({ ...spot, ...size }, other))).sort((a, b) => far(a) - far(b));
    if (free.length > 0) return free[0];
  }
  return at(0, 0);
}

const covers = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * A new segment, with its title clear of the cards already there. Its top edge
 * goes up over a card that would cover the title, so the card ends up inside.
 * Where another segment is in the way, the new one goes to open space instead.
 * No card and no other segment is moved.
 */
export function aroundCards(spot: Box, cards: readonly Box[], segments: readonly Box[]): Box {
  const bottom = spot.y + spot.height;
  let box = spot;
  // Each round goes above at least one more card, so there are never more rounds than cards.
  for (let round = 0; round <= cards.length; round += 1) {
    const title = { ...box, height: TITLE_BAR };
    const inTheWay = cards.filter((card) => covers(title, card));
    if (inTheWay.length === 0) break;
    const y = Math.min(...inTheWay.map((card) => card.y)) - TITLE_BAR;
    box = { ...box, y, height: bottom - y };
  }
  if (box === spot || !segments.some((segment) => clash(box, segment))) return box;
  const size = { width: spot.width, height: spot.height };
  return { ...freeSpot(centreOf(spot), size, [...segments, ...cards]), ...size };
}

export type Side = 'left' | 'right' | 'top' | 'bottom';
export type LinkEnd = Point & { side: Side };

const sideOf = (box: Box, side: Side): LinkEnd => {
  const middle = centreOf(box);
  if (side === 'left') return { x: box.x, y: middle.y, side };
  if (side === 'right') return { x: box.x + box.width, y: middle.y, side };
  return { x: middle.x, y: side === 'top' ? box.y : box.y + box.height, side };
};

/** Where an arrow leaves one card and reaches the other: the two sides that face each other across the wider gap. */
export function linkEnds(source: Box, target: Box): { from: LinkEnd; to: LinkEnd } {
  const across = Math.max(target.x - (source.x + source.width), source.x - (target.x + target.width));
  const down = Math.max(target.y - (source.y + source.height), source.y - (target.y + target.height));
  const [a, b] = [centreOf(source), centreOf(target)];
  if (across >= down) return b.x >= a.x ? { from: sideOf(source, 'right'), to: sideOf(target, 'left') } : { from: sideOf(source, 'left'), to: sideOf(target, 'right') };
  return b.y >= a.y ? { from: sideOf(source, 'bottom'), to: sideOf(target, 'top') } : { from: sideOf(source, 'top'), to: sideOf(target, 'bottom') };
}

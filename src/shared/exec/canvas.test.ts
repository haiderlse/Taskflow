import { describe, it, expect } from 'vitest';
import { CARD_HEIGHT, CARD_WIDTH, TITLE_BAR, aroundCards, centreOf, freeSpot, linkEnds, resettle, segmentAt, type Box, type PlacedThought } from './canvas';

const box = (id: string, x: number, y: number, width: number, height: number) => ({ id, x, y, width, height });
const card = (id: string, x: number, y: number, segmentId: string | null = null): PlacedThought => ({ id, x, y, segmentId });
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('segmentAt', () => {
  const left = box('left', 0, 0, 400, 300);
  const right = box('right', 500, 0, 400, 300);

  it('is the segment that holds the middle of the card', () => {
    expect(segmentAt(card('a', 20, 20), [left, right])?.id).toBe('left');
    expect(segmentAt(card('a', 520, 20), [left, right])?.id).toBe('right');
    // Hanging over the edge, but more in than out.
    expect(segmentAt(card('a', 400 - CARD_WIDTH / 2 - 1, 20), [left, right])?.id).toBe('left');
  });

  it('is nothing for a card outside every segment', () => {
    expect(segmentAt(card('a', 400 - CARD_WIDTH / 2 + 1, 20), [left, right])).toBeNull();
    expect(segmentAt(card('a', 0, 5000), [left, right])).toBeNull();
    expect(segmentAt(card('a', 0, 0), [])).toBeNull();
  });

  it('uses the height the card really has', () => {
    expect(segmentAt({ ...card('a', 20, 250), height: 60 }, [left])?.id).toBe('left');
    expect(segmentAt({ ...card('a', 20, 250), height: 200 }, [left])).toBeNull();
  });

  it('prefers the smaller of two that overlap', () => {
    const inner = box('inner', 10, 10, 300, 200);
    expect(segmentAt(card('a', 20, 20), [left, inner])?.id).toBe('inner');
    expect(segmentAt(card('a', 20, 20), [inner, left])?.id).toBe('inner');
  });
});

describe('resettle', () => {
  const ideas = box('ideas', 0, 0, 400, 300);
  const other = box('other', 1000, 0, 400, 300);

  it('takes in loose cards the segment now covers and lets go of its own that it no longer does', () => {
    const cards = [card('loose in', 20, 20), card('mine in', 20, 100, 'ideas'), card('mine out', 700, 0, 'ideas'), card('loose out', 700, 400)];
    expect(resettle('ideas', cards, [ideas, other])).toEqual([{ id: 'loose in', segmentId: 'ideas' }, { id: 'mine out', segmentId: null }]);
  });

  it("hands a card it let go to the segment it is now in, and never takes another segment's card", () => {
    expect(resettle('ideas', [card('a', 1020, 20, 'ideas')], [ideas, other])).toEqual([{ id: 'a', segmentId: 'other' }]);
    expect(resettle('ideas', [card('b', 20, 20, 'other')], [ideas, other])).toEqual([]);
  });
});

describe('freeSpot', () => {
  const size = { width: CARD_WIDTH, height: CARD_HEIGHT };

  it('is centred on the point when nothing is there', () => {
    expect(centreOf({ ...freeSpot({ x: 300, y: 200 }, size, []), ...size })).toEqual({ x: 300, y: 200 });
  });

  it('steps aside for what is already there, so twelve quick thoughts never cover each other', () => {
    const placed: Box[] = [];
    for (let i = 0; i < 12; i += 1) {
      const spot = { ...freeSpot({ x: 0, y: 0 }, size, placed), ...size };
      expect(placed.some((other) => overlaps(other, spot))).toBe(false);
      placed.push(spot);
    }
    // And they stay near the point they were dropped at.
    expect(Math.max(...placed.map((spot) => Math.hypot(centreOf(spot).x, centreOf(spot).y)))).toBeLessThan(700);
  });
});

describe('aroundCards', () => {
  const spot = { x: 0, y: 0, width: 360, height: 280 };
  const at = (x: number, y: number, height = CARD_HEIGHT): Box => ({ x, y, width: CARD_WIDTH, height });
  const covered = (segment: Box, cards: Box[]) => cards.some((other) => overlaps({ ...segment, height: TITLE_BAR }, other));

  it('leaves a segment as it is when no card touches its title', () => {
    expect(aroundCards(spot, [], [])).toEqual(spot);
    expect(aroundCards(spot, [at(60, 100), at(60, 900)], [])).toEqual(spot);
  });

  it('raises the top edge over a card that would cover the title, and keeps the bottom where it was', () => {
    const cards = [at(60, 10)];
    const segment = aroundCards(spot, cards, []);
    expect(segment).toEqual({ x: 0, y: 10 - TITLE_BAR, width: 360, height: 280 + TITLE_BAR - 10 });
    expect(covered(segment, cards)).toBe(false);
  });

  it('goes on until no card is in the way, one that only leans in from the side included', () => {
    const cards = [at(60, 10), at(-200, -90), at(200, -190)];
    const segment = aroundCards(spot, cards, []);
    expect(covered(segment, cards)).toBe(false);
    expect(segment.y).toBe(-190 - TITLE_BAR);
    expect(segment.y + segment.height).toBe(280);
  });

  it('goes to open space instead when there is another segment right above', () => {
    const above = { x: 0, y: -310, width: 360, height: 280 };
    const cards = [at(60, 10)];
    const segment = aroundCards(spot, cards, [above]);
    expect(segment).toMatchObject({ width: 360, height: 280 });
    expect([above, ...cards].some((other) => overlaps(segment, other))).toBe(false);
  });
});

describe('linkEnds', () => {
  const a = { x: 0, y: 0, width: 100, height: 50 };

  it('leaves from the side that faces the other card and arrives at the side that faces back', () => {
    expect(linkEnds(a, { ...a, x: 300 })).toEqual({ from: { x: 100, y: 25, side: 'right' }, to: { x: 300, y: 25, side: 'left' } });
    expect(linkEnds(a, { ...a, x: -300 })).toEqual({ from: { x: 0, y: 25, side: 'left' }, to: { x: -200, y: 25, side: 'right' } });
    expect(linkEnds(a, { ...a, y: 200 })).toEqual({ from: { x: 50, y: 50, side: 'bottom' }, to: { x: 50, y: 200, side: 'top' } });
    expect(linkEnds(a, { ...a, y: -200 })).toEqual({ from: { x: 50, y: 0, side: 'top' }, to: { x: 50, y: -150, side: 'bottom' } });
  });

  it('goes by the wider gap, so a card below and a little to the side is reached from below', () => {
    expect(linkEnds(a, { ...a, x: 110, y: 200 }).from.side).toBe('bottom');
    expect(linkEnds(a, { ...a, x: 300, y: 60 }).from.side).toBe('right');
  });
});

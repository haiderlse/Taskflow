import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type Database from 'better-sqlite3';
import { createApp } from '../../server/app';
import { initSchema, openDb } from '../../server/db/connection';
import { prepareExecDb } from '../../server/exec/db/prepare';
import { getCanvas } from '../../server/exec/canvas/store';
import { renderRoute } from '../test/render';
import { dragBy, layOutFlow } from '../test/flow';

/**
 * The real screen over the real API and a real database: what each test ends on
 * is what the database holds, and what a fresh load of the page shows.
 */

let db: Database.Database;
let server: Server;
let online: boolean;
/** Set to lose the server's answer to the next write, after the server has done it. */
let loseAnswer: boolean;
let writes: { method: string; path: string }[];
const nodeFetch = globalThis.fetch;

beforeEach(async () => {
  layOutFlow();
  const legacy = openDb(':memory:');
  initSchema(legacy);
  db = prepareExecDb(':memory:');
  server = createApp(legacy, db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  online = true;
  loseAnswer = false;
  writes = [];
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    if (method !== 'GET') writes.push({ method, path });
    if (!online) throw new TypeError('fetch failed');
    const answer = await nodeFetch(`http://127.0.0.1:${port}${path}`, { method, headers: init.headers, body: init.body });
    if (method !== 'GET' && loseAnswer) {
      loseAnswer = false;
      throw new TypeError('network changed');
    }
    return answer;
  });
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await new Promise((resolve) => server.close(resolve));
  db.close();
});

const open = async () => {
  renderRoute('/canvas');
  await waitFor(() => {
    expect(document.querySelector('.react-flow')).not.toBeNull();
    expect(cards()).toHaveLength(saved().thoughts.length);
  }, { timeout: 5000 });
};
const reload = async () => {
  cleanup();
  await open();
};
const saved = () => getCanvas(db);
const cards = () => screen.queryAllByTestId('thought');
const card = (text: string) => {
  const found = cards().find((other) => other.textContent === text);
  if (!found) throw new Error(`no card "${text}" among ${cards().map((other) => other.textContent).join(' | ')}`);
  return found;
};
const nodeOf = (element: Element) => element.closest('.react-flow__node') as HTMLElement;
const segment = (title: string) => {
  const found = screen.getAllByTestId('segment').find((other) => other.textContent === title);
  if (!found) throw new Error(`no segment "${title}"`);
  return found;
};
const barOf = (title: string) => segment(title).querySelector('.canvas-segment-bar') as HTMLElement;
const thought = (text: string) => {
  const found = saved().thoughts.find((other) => other.content === text);
  if (!found) throw new Error(`"${text}" is not in the database`);
  return found;
};
const segmentRow = (title: string) => saved().segments.find((other) => other.title === title);
/** Screen pixels per canvas unit just now. */
const zoom = () => Number(/scale\(([\d.]+)\)/.exec((document.querySelector('.react-flow__viewport') as HTMLElement).style.transform)?.[1]);
const dragOnCanvas = (handle: Element, dx: number, dy: number) => dragBy(handle, dx * zoom(), dy * zoom());
/** Within the few pixels that starting a drag takes. */
const near = (value: number, expected: number) => expect(Math.abs(value - expected)).toBeLessThan(6);
const allSaved = () => waitFor(() => expect(screen.getByText('Saved')).toBeInTheDocument(), { timeout: 4000 });

const FIRST = 'Get a thought down the moment it arrives. Sort it later.';
const SECOND = 'Seeing how thoughts connect shows what to do next.';
const THIRD = 'Which of these is worth acting on this week?';

describe('/canvas', () => {
  it('opens on the sample map: two segments, four thoughts and two arrows', async () => {
    await open();
    expect(screen.getAllByTestId('segment').map((other) => other.textContent)).toEqual(['Core Idea', 'Open Questions']);
    expect(cards()).toHaveLength(4);
    await waitFor(() => expect(document.querySelectorAll('.react-flow__edge-path')).toHaveLength(2));
    expect(screen.getByText('so ask')).toBeInTheDocument();
    expect(screen.getByText('Saved')).toBeInTheDocument();
    expect(writes).toEqual([]);
  });

  it('drops a quick thought in the middle, is ready for the next, and has both after a reload', async () => {
    await open();
    const bar = screen.getByRole('textbox', { name: 'Quick Dump' });
    await userEvent.type(bar, 'Ask Kashif about the audit{Enter}خیال یہاں لکھو{Enter}');
    expect(bar).toHaveValue('');
    expect(bar).toHaveFocus();
    await allSaved();
    const [one, two] = [thought('Ask Kashif about the audit'), thought('خیال یہاں لکھو')];
    // Beside each other, never on top.
    expect(Math.abs(one.x - two.x) >= 240 || Math.abs(one.y - two.y) >= 76).toBe(true);
    await reload();
    expect(card('Ask Kashif about the audit')).toBeInTheDocument();
    expect(card('خیال یہاں لکھو')).toBeInTheDocument();
  });

  it('does nothing with an empty Quick Dump', async () => {
    await open();
    await userEvent.type(screen.getByRole('textbox', { name: 'Quick Dump' }), '   {Enter}');
    expect(cards()).toHaveLength(4);
    expect(writes).toEqual([]);
  });

  it('moves a card out of its segment and into another, and the database follows', async () => {
    await open();
    const from = thought(FIRST);
    dragOnCanvas(card(FIRST), 0, 600);
    await waitFor(() => expect(thought(FIRST).segmentId).toBeNull(), { timeout: 3000 });
    near(thought(FIRST).y, from.y + 600);
    expect(card(FIRST)).toHaveAttribute('data-segment', '');
    dragOnCanvas(card(FIRST), 480, -480);
    await waitFor(() => expect(thought(FIRST).segmentId).toBe(segmentRow('Open Questions')?.id), { timeout: 3000 });
    await reload();
    expect(card(FIRST)).toHaveAttribute('data-segment', segmentRow('Open Questions')?.id);
  });

  it('moves the selected card with the arrow keys, out of its segment too, and opens it with Enter', async () => {
    await open();
    const node = nodeOf(card(SECOND));
    fireEvent.click(node);
    for (let i = 0; i < 12; i += 1) fireEvent.keyDown(node, { key: 'ArrowDown', shiftKey: true });
    await allSaved();
    expect(thought(SECOND).y).toBeGreaterThan(300);
    expect(thought(SECOND).segmentId).toBeNull();
    fireEvent.keyDown(node, { key: 'Enter' });
    expect(await screen.findByRole('textbox', { name: 'Thought' })).toHaveFocus();
  });

  it('saves one move once, half a second after it ends', async () => {
    await open();
    dragOnCanvas(card(FIRST), 10, 10);
    expect(writes).toEqual([]);
    expect(screen.getByText('Saving…')).toBeInTheDocument();
    await allSaved();
    expect(writes).toEqual([{ method: 'PATCH', path: `/api/exec/thoughts/${thought(FIRST).id}` }]);
  });

  it('moves a segment by its title bar with its cards inside', async () => {
    await open();
    const [box, one, two, other] = [segmentRow('Core Idea')!, thought(FIRST), thought(SECOND), thought(THIRD)];
    dragOnCanvas(barOf('Core Idea'), -300, 200);
    await allSaved();
    const now = segmentRow('Core Idea')!;
    near(now.x, box.x - 300);
    near(now.y, box.y + 200);
    for (const [text, was] of [[FIRST, one], [SECOND, two]] as const) {
      // Exactly as far as the segment went.
      expect(thought(text).x - was.x).toBeCloseTo(now.x - box.x, 6);
      expect(thought(text).y - was.y).toBeCloseTo(now.y - box.y, 6);
      expect(thought(text).segmentId).toBe(box.id);
    }
    expect(thought(THIRD)).toEqual(other);
  });

  it('resizes a segment by its corner and lets go of the card left outside', async () => {
    await open();
    const box = segmentRow('Core Idea')!;
    const corner = nodeOf(segment('Core Idea')).querySelector('.canvas-grip') as HTMLElement;
    dragOnCanvas(corner, 0, -140);
    await allSaved();
    expect(Math.round(segmentRow('Core Idea')!.height)).toBe(box.height - 140);
    expect(thought(FIRST).segmentId).toBe(box.id);
    expect(thought(SECOND).segmentId).toBeNull();
    await reload();
    expect(card(SECOND)).toHaveAttribute('data-segment', '');
  });

  it('adds a segment, lets it be named at once, renamed and recoloured', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'New Segment' }));
    const title = await screen.findByRole('textbox', { name: 'Segment title' });
    await userEvent.clear(title);
    await userEvent.type(title, 'Next week{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: 'Purple' }));
    await allSaved();
    expect(segmentRow('Next week')).toMatchObject({ color: '#8d84e8', width: 360, height: 280 });
    await reload();
    expect(segment('Next week')).toBeInTheDocument();
  });

  it('edits a thought in place and keeps every word', async () => {
    await open();
    fireEvent.doubleClick(card(FIRST));
    const field = await screen.findByRole('textbox', { name: 'Thought' });
    await userEvent.clear(field);
    await userEvent.type(field, 'Write it down{Enter}then sort it');
    // Backspace takes a letter, not the card.
    await userEvent.type(field, '!{Backspace}');
    fireEvent.keyDown(field, { key: 'Escape' });
    await allSaved();
    expect(thought('Write it down\nthen sort it').id).toBeTruthy();
    expect(cards()).toHaveLength(4);
    await reload();
    expect(card('Write it down\nthen sort it')).toBeInTheDocument();
  });

  it('links two cards by dragging from one to the other, then unlinks them', async () => {
    await open();
    const [source, target] = [nodeOf(card(FIRST)), nodeOf(card(THIRD))];
    const drop = target.querySelector('.canvas-target') as HTMLElement;
    document.elementFromPoint = () => drop;
    dragBy(source.querySelector('.canvas-dot') as HTMLElement, 300, 0);
    const link = () => saved().connections.find((other) => other.sourceThoughtId === thought(FIRST).id && other.targetThoughtId === thought(THIRD).id);
    await waitFor(() => expect(link()).toBeTruthy(), { timeout: 3000 });
    await waitFor(() => expect(document.querySelectorAll('.react-flow__edge-path')).toHaveLength(3));

    const drawn = () => document.querySelector(`.react-flow__edge[data-id="${link()?.id}"]`) as Element;
    fireEvent.click(drawn());
    await userEvent.type(await screen.findByRole('textbox', { name: 'Link label' }), 'which one?');
    await allSaved();
    expect(link()?.label).toBe('which one?');
    await userEvent.click(screen.getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(saved().connections).toHaveLength(2), { timeout: 3000 });
    expect(screen.getByText('Unlinked')).toBeInTheDocument();
  });

  it('deletes a card with the Delete key and puts it back, links and all, with Undo', async () => {
    await open();
    const before = saved();
    fireEvent.click(nodeOf(card(SECOND)));
    fireEvent.keyDown(document.body, { key: 'Delete', code: 'Delete' });
    fireEvent.keyUp(document.body, { key: 'Delete', code: 'Delete' });
    await waitFor(() => expect(saved().thoughts).toHaveLength(3), { timeout: 3000 });
    expect(saved().connections).toEqual([]);
    await userEvent.click(within((await screen.findByText('Deleted the thought')).parentElement as HTMLElement).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(saved().connections).toHaveLength(2), { timeout: 3000 });
    expect(thought(SECOND)).toMatchObject({ x: before.thoughts[1].x, y: before.thoughts[1].y, segmentId: before.thoughts[1].segmentId });
  });

  it('keeps an empty canvas empty: the sample does not come back', async () => {
    db.exec('DELETE FROM connections; DELETE FROM thoughts; DELETE FROM segments;');
    await open();
    expect(screen.getByText('Nothing on your mind yet')).toBeInTheDocument();
    await reload();
    expect(cards()).toEqual([]);
  });

  it('sends what was typed a moment ago when the page is closed', async () => {
    await open();
    fireEvent.doubleClick(card(FIRST));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Thought' }), { target: { value: 'Closing now' } });
    expect(writes).toEqual([]);
    fireEvent(window, new Event('pagehide'));
    // Before anything else runs, as a closing page needs.
    expect(writes).toEqual([{ method: 'PATCH', path: expect.stringContaining('/thoughts/') }]);
    await waitFor(() => expect(thought('Closing now')).toBeTruthy());
  });

  it('says so while the server cannot be reached, warns before closing, and saves when it is back', async () => {
    await open();
    online = false;
    dragOnCanvas(card(FIRST), 0, 600);
    expect(await screen.findByText('Not saved yet, trying again', undefined, { timeout: 3000 })).toBeInTheDocument();
    const closing = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    online = true;
    await waitFor(() => expect(thought(FIRST).segmentId).toBeNull(), { timeout: 4000 });
    await allSaved();
  });

  it('does not make a card twice when the answer to its saving got lost', async () => {
    await open();
    loseAnswer = true;
    await userEvent.type(screen.getByRole('textbox', { name: 'Quick Dump' }), 'Only once{Enter}');
    expect(await screen.findByText('Not saved yet, trying again', undefined, { timeout: 3000 })).toBeInTheDocument();
    await allSaved();
    expect(saved().thoughts.filter((other) => other.content === 'Only once')).toHaveLength(1);
    expect(screen.queryByText(/Could not save/)).toBeNull();
  });

  it('says so and shows what is really there when a change is refused', async () => {
    await open();
    // Deleted on another device meanwhile.
    db.prepare('DELETE FROM thoughts WHERE content = ?').run(FIRST);
    dragOnCanvas(card(FIRST), 0, 600);
    expect(await screen.findByText('Could not save that: no such thought', undefined, { timeout: 3000 })).toBeInTheDocument();
    await waitFor(() => expect(cards()).toHaveLength(3));
  });

  it('picks up what was added on another device when the page is looked at again', async () => {
    await open();
    db.prepare("INSERT INTO thoughts (id, content, x, y, created_at, updated_at) VALUES ('0b0f1d6e-1111-4111-8111-111111111111', 'From the phone', 0, 700, '2026-12-29T05:00:00.000Z', '2026-12-29T05:00:00.000Z')").run();
    fireEvent(window, new Event('visibilitychange'));
    await waitFor(() => expect(card('From the phone')).toBeInTheDocument());
  });

  it('zooms and pans, and a quick thought lands in the middle of wherever that is', async () => {
    await open();
    const viewport = () => (document.querySelector('.react-flow__viewport') as HTMLElement).style.transform;
    const before = zoom();
    await userEvent.click(screen.getByRole('button', { name: /zoom out/i }));
    await waitFor(() => expect(zoom()).toBeLessThan(before));
    const still = viewport();
    dragBy(document.querySelector('.react-flow__pane') as Element, -900, 0);
    await waitFor(() => expect(viewport()).not.toBe(still));
    const [, x, y] = /translate\((-?[\d.]+)px, ?(-?[\d.]+)px\)/.exec(viewport()) ?? [];
    await userEvent.type(screen.getByRole('textbox', { name: 'Quick Dump' }), 'Over here{Enter}');
    await allSaved();
    near(thought('Over here').x + 120, (600 - Number(x)) / zoom());
    near(thought('Over here').y + 38, (350 - Number(y)) / zoom());
    expect(thought('Over here').segmentId).toBeNull();
  });

  it('offers to try again when the canvas cannot be read', async () => {
    online = false;
    renderRoute('/canvas');
    const alert = await screen.findByText(/Could not load the canvas/, undefined, { timeout: 5000 });
    online = true;
    await userEvent.click(within(alert.parentElement as HTMLElement).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(cards()).toHaveLength(4), { timeout: 5000 });
  });
});

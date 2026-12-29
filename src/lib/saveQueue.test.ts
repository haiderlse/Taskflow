import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createSaveQueue, SAVE_DELAY_MS, type SaveOp, type SaveOutcome } from './saveQueue';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

type Kind = 'thoughts' | 'segments';
const seen = (op: SaveOp<Kind>) => `${op.type} ${op.kind}/${op.id}${op.body ? ` ${JSON.stringify(op.body)}` : ''}`;

/** A queue over a server that answers as told and remembers what it was sent. */
function setup(answer: (op: SaveOp<Kind>) => SaveOutcome | Promise<SaveOutcome> = () => 'saved') {
  const sent: string[] = [];
  const rejected: string[] = [];
  const queue = createSaveQueue<Kind>({
    send: async (op) => {
      sent.push(seen(op));
      return answer(op);
    },
    onRejected: (op) => rejected.push(seen(op)),
  });
  return { queue, sent, rejected };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('the save queue', () => {
  it('waits half a second after the last change, then sends one patch with all of them', async () => {
    const { queue, sent } = setup();
    expect(SAVE_DELAY_MS).toBe(500);
    queue.patch('thoughts', 'a', { x: 1 });
    await pass(400);
    queue.patch('thoughts', 'a', { x: 2, content: 'h' });
    await pass(400);
    queue.patch('thoughts', 'a', { content: 'hi' });
    await pass(499);
    expect(sent).toEqual([]);
    expect(queue.getStatus()).toBe('saving');
    await pass(1);
    expect(sent).toEqual(['patch thoughts/a {"x":2,"content":"hi"}']);
    expect(queue.getStatus()).toBe('saved');
  });

  it('keeps separate cards separate', async () => {
    const { queue, sent } = setup();
    queue.patch('thoughts', 'a', { x: 1 });
    queue.patch('thoughts', 'b', { x: 2 });
    queue.patch('segments', 'a', { x: 3 });
    await pass(500);
    expect(sent).toEqual(['patch thoughts/a {"x":1}', 'patch thoughts/b {"x":2}', 'patch segments/a {"x":3}']);
  });

  it('sends a creation at once and what follows it only after it is there', async () => {
    let arrive = () => {};
    const { queue, sent } = setup((op) => (op.type === 'create' ? new Promise((resolve) => (arrive = () => resolve('saved'))) : 'saved'));
    queue.create('segments', 's', { title: 'S' });
    queue.create('thoughts', 'a', { segmentId: 's' });
    queue.patch('thoughts', 'b', { segmentId: 's' });
    await pass(1000);
    expect(sent).toEqual(['create segments/s {"title":"S"}']);
    arrive();
    await pass(0);
    arrive();
    await pass(0);
    expect(sent).toEqual(['create segments/s {"title":"S"}', 'create thoughts/a {"segmentId":"s"}', 'patch thoughts/b {"segmentId":"s"}']);
  });

  it('folds a change into a creation that has not gone out yet', async () => {
    let arrive = () => {};
    const { queue, sent } = setup(() => new Promise((resolve) => (arrive = () => resolve('saved'))));
    queue.create('segments', 's', {});
    queue.create('thoughts', 'a', { content: '' });
    queue.patch('thoughts', 'a', { content: 'later' });
    arrive();
    await pass(0);
    expect(sent.slice(1)).toEqual(['create thoughts/a {"content":"later"}']);
  });

  it('drops what a deletion makes pointless, and sends nothing for a card that never left', async () => {
    let arrive = () => {};
    const { queue, sent } = setup((op) => (op.id === 'first' ? new Promise((resolve) => (arrive = () => resolve('saved'))) : 'saved'));
    queue.create('thoughts', 'first', {});
    queue.patch('thoughts', 'a', { x: 1 });
    queue.remove('thoughts', 'a');
    queue.create('thoughts', 'b', {});
    queue.remove('thoughts', 'b');
    arrive();
    await pass(1000);
    expect(sent).toEqual(['create thoughts/first {}', 'delete thoughts/a']);
  });

  it('can delete a card and put it back', async () => {
    const { queue, sent } = setup();
    queue.remove('thoughts', 'a');
    queue.create('thoughts', 'a', { content: 'back' });
    queue.patch('thoughts', 'a', { content: 'back again' });
    await pass(1000);
    expect(sent).toEqual(['delete thoughts/a', 'create thoughts/a {"content":"back again"}']);
  });

  it('keeps a change the server could not be reached for, says so, and tries again until it is saved', async () => {
    let up = false;
    const { queue, sent, rejected } = setup(() => (up ? 'saved' : 'retry'));
    const statuses: string[] = [];
    queue.subscribe(() => statuses.push(queue.getStatus()));
    queue.patch('thoughts', 'a', { content: 'keep me' });
    await pass(500);
    expect(queue.getStatus()).toBe('failing');
    queue.patch('thoughts', 'a', { content: 'keep me safe' });
    up = true;
    await pass(30_000);
    expect(queue.getStatus()).toBe('saved');
    expect(sent.at(-1)).toBe('patch thoughts/a {"content":"keep me safe"}');
    expect(rejected).toEqual([]);
    expect(statuses.filter((status, i) => status !== statuses[i - 1])).toEqual(['saving', 'failing', 'saved']);
  });

  it('folds a change made while a failed one was on its way into it, so an old text never lands after a new one', async () => {
    let fail = () => {};
    const { queue, sent } = setup((op) => (op.body?.content === 'old' ? new Promise((resolve) => (fail = () => resolve('retry'))) : 'saved'));
    queue.patch('thoughts', 'a', { content: 'old', x: 1 });
    await pass(500);
    queue.patch('thoughts', 'a', { content: 'new' });
    fail();
    await pass(30_000);
    expect(sent.slice(1)).toEqual(['patch thoughts/a {"content":"new","x":1}']);
  });

  it('gives up on a change the server refuses, reports it, and carries on with the rest', async () => {
    const { queue, sent, rejected } = setup((op) => (op.id === 'bad' ? 'rejected' : 'saved'));
    queue.create('thoughts', 'bad', {});
    queue.create('thoughts', 'good', {});
    await pass(10_000);
    expect(sent).toEqual(['create thoughts/bad {}', 'create thoughts/good {}']);
    expect(rejected).toEqual(['create thoughts/bad {}']);
    expect(queue.getStatus()).toBe('saved');
  });

  it('sends everything at once, without waiting, when the page is closing', () => {
    const { queue, sent } = setup();
    queue.patch('thoughts', 'a', { content: 'typed a moment ago' });
    queue.patch('segments', 's', { x: 1 });
    queue.sendNow();
    // Synchronously: a closing page runs nothing later.
    expect(sent).toEqual(['patch thoughts/a {"content":"typed a moment ago"}', 'patch segments/s {"x":1}']);
  });

  it('settles once every change has been tried, so the canvas is read after its own writes', async () => {
    const { queue, sent } = setup();
    queue.patch('thoughts', 'a', { x: 1 });
    let settled = false;
    void queue.settle().then(() => (settled = true));
    await pass(0);
    expect([settled, sent.length]).toEqual([true, 1]);
    await expect(queue.settle()).resolves.toBeUndefined();
  });

  it('settles even while the server is down', async () => {
    const { queue } = setup(() => 'retry');
    queue.patch('thoughts', 'a', { x: 1 });
    let settled = false;
    void queue.settle().then(() => (settled = true));
    await pass(0);
    expect(settled).toBe(true);
    expect(queue.getStatus()).toBe('failing');
  });

  it('counts every change, so a read can tell whether it is still current', () => {
    const { queue } = setup();
    const before = queue.getRevision();
    queue.patch('thoughts', 'a', { x: 1 });
    expect(queue.getRevision()).toBeGreaterThan(before);
  });
});

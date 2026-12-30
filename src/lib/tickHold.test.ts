import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { HOLD_MS, tickHoldOf } from './tickHold';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const pointer = (there: { on: boolean }) => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.spyOn(document, 'querySelector').mockImplementation(() => (there.on ? document.body : null));
};

describe('tickHold', () => {
  it('reads the lists again after the shortest stay, and lets the row go once they are here', async () => {
    const hold = tickHoldOf(new QueryClient());
    let arrive = () => {};
    const refresh = vi.fn(() => new Promise<void>((resolve) => { arrive = resolve; }));
    hold.hold('a');
    hold.whenFree(refresh);
    await vi.advanceTimersByTimeAsync(HOLD_MS - 100);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(400);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(hold.has('a')).toBe(true);
    arrive();
    await vi.advanceTimersByTimeAsync(0);
    expect(hold.has('a')).toBe(false);
  });

  it('waits for as long as the pointer stays, and starts the time again on another press', async () => {
    const there = { on: true };
    pointer(there);
    const hold = tickHoldOf(new QueryClient());
    const refresh = vi.fn(async () => undefined);
    hold.hold('a');
    hold.whenFree(refresh);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(refresh).not.toHaveBeenCalled();
    hold.hold('a');
    there.on = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(800);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('opens a row again when its tick is taken back, and keeps the others', () => {
    const hold = tickHoldOf(new QueryClient());
    const told = vi.fn();
    const stop = hold.subscribe(told);
    hold.hold('a');
    hold.hold('b');
    hold.drop('a');
    expect([hold.has('a'), hold.has('b')]).toEqual([false, true]);
    expect(told).toHaveBeenCalledTimes(3);
    stop();
    hold.drop('b');
    expect(told).toHaveBeenCalledTimes(3);
  });

  it('is one for all lists of a page, and reads at once when nothing is held', () => {
    const client = new QueryClient();
    expect(tickHoldOf(client)).toBe(tickHoldOf(client));
    const refresh = vi.fn(async () => undefined);
    tickHoldOf(client).whenFree(refresh);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

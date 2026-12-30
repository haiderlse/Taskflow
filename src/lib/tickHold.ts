import type { QueryClient } from '@tanstack/react-query';

/** The shortest time a ticked row stays where it is. */
export const HOLD_MS = 1500;
const CHECK_MS = 100;
/** The pointer has to be off the circles this long, so a list never moves while it is on its way to the next one. */
const AWAY_MS = 200;

/** Marked in the page on a row's circle, and on a whole row once it is ticked. */
const HELD_SPOTS = '[data-tick]:hover, [data-ticked]:hover';

const canHover = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover)').matches;
const pointerIsThere = (): boolean => canHover() && document.querySelector(HELD_SPOTS) !== null;

export type TickHold = {
  /** Keeps the task's row where it is. A further press on it starts the time again. */
  hold: (taskId: string) => void;
  /** The task is open again: its tick was refused or taken back. */
  drop: (taskId: string) => void;
  has: (taskId: string) => boolean;
  /** Runs once every row may go, at once when none is held. */
  whenFree: (refresh: () => Promise<unknown>) => void;
  subscribe: (listener: () => void) => () => void;
};

/**
 * Holds the lists still after a tick. The task is finished at once, but the lists are read
 * again only when the pointer has left the spot, so no other row slides under it.
 */
function createTickHold(): TickHold {
  let held: ReadonlySet<string> = new Set();
  let refresh: (() => Promise<unknown>) | null = null;
  let since = 0;
  let awaySince = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  const listeners = new Set<() => void>();
  const set = (next: ReadonlySet<string>) => {
    held = next;
    listeners.forEach((listener) => listener());
  };
  const stop = () => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  const forget = (ids: ReadonlySet<string>) => set(new Set([...held].filter((id) => !ids.has(id))));
  const release = () => {
    stop();
    const run = refresh;
    const going = held;
    refresh = null;
    if (run === null) return;
    // They stay ticked until the new lists are here, or the rows would show as open for a moment.
    void run().catch(() => undefined).then(() => forget(going));
  };
  const check = () => {
    const now = Date.now();
    if (pointerIsThere()) awaySince = now;
    // Until the finish itself is saved there is nothing newer to read.
    if (refresh !== null && now - since >= HOLD_MS && now - awaySince >= AWAY_MS) release();
  };
  return {
    hold: (taskId) => {
      since = Date.now();
      if (!held.has(taskId)) set(new Set([...held, taskId]));
      timer ??= setInterval(check, CHECK_MS);
    },
    drop: (taskId) => {
      if (held.has(taskId)) forget(new Set([taskId]));
      if (held.size === 0) release();
    },
    has: (taskId) => held.has(taskId),
    whenFree: (run) => {
      refresh = run;
      if (held.size === 0) release();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const holds = new WeakMap<QueryClient, TickHold>();

/** One for all lists on the page: they share their data, so they wait together. */
export function tickHoldOf(client: QueryClient): TickHold {
  const known = holds.get(client);
  if (known) return known;
  const made = createTickHold();
  holds.set(client, made);
  return made;
}

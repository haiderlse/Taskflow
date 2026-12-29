/**
 * Saves edits as they are made. Changes to one item within half a second of each
 * other go out as one patch; creations and deletions go at once, in the order they
 * were made, so nothing refers to a card or a segment the server has not heard of.
 * What cannot be sent is kept and tried again; what the server refuses is reported
 * and let go.
 */

export const SAVE_DELAY_MS = 500;
const RETRY_MS = [1000, 2000, 5000, 10_000];

type Body = Record<string, unknown>;
export type SaveOp<K extends string> = { type: 'create' | 'patch' | 'delete'; kind: K; id: string; body?: Body };
/** `retry`: it may work later (no connection, a server error). `rejected`: it never will. */
export type SaveOutcome = 'saved' | 'retry' | 'rejected';
export type SaveStatus = 'saved' | 'saving' | 'failing';

type Entry<K extends string> = { op: SaveOp<K>; due: number; sending: boolean };
type Options<K extends string> = { send: (op: SaveOp<K>, attempt: number) => Promise<SaveOutcome>; onRejected: (op: SaveOp<K>) => void };

export type SaveQueue<K extends string> = {
  create: (kind: K, id: string, body: Body) => void;
  patch: (kind: K, id: string, body: Body) => void;
  remove: (kind: K, id: string) => void;
  /** Forgets changes to an item that have not gone out: for a link whose card is being deleted. */
  forget: (kind: K, id: string) => void;
  /** Sends everything in this very call. For a page that is closing. */
  sendNow: () => void;
  /** Resolves when everything waiting has been tried once. */
  settle: () => Promise<void>;
  getStatus: () => SaveStatus;
  /** Goes up with every change. */
  getRevision: () => number;
  subscribe: (listener: () => void) => () => void;
};

export function createSaveQueue<K extends string>({ send, onRejected }: Options<K>): SaveQueue<K> {
  let entries: Entry<K>[] = [];
  let failures = 0;
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let status: SaveStatus = 'saved';
  let settling: (() => void)[] = [];
  const listeners = new Set<() => void>();

  const sending = () => entries.some((entry) => entry.sending);
  const waitingFor = (kind: K, id: string) => entries.filter((entry) => !entry.sending && entry.op.kind === kind && entry.op.id === id);

  const announce = () => {
    const next: SaveStatus = entries.length === 0 ? 'saved' : failures > 0 ? 'failing' : 'saving';
    if (next === status) return;
    status = next;
    listeners.forEach((listener) => listener());
  };

  const releaseSettled = () => {
    if (entries.length > 0 && failures === 0) return;
    const done = settling;
    settling = [];
    done.forEach((resolve) => resolve());
  };

  /** What may go now: a run of patches side by side, or one creation or deletion alone. */
  const nextBatch = (now: number): Entry<K>[] => {
    const ready = entries.filter((entry) => entry.due <= now);
    if (ready.length === 0 || ready[0].op.type !== 'patch') return ready.slice(0, 1);
    const end = ready.findIndex((entry) => entry.op.type !== 'patch');
    return end === -1 ? ready : ready.slice(0, end);
  };

  /** A change made while this one was on its way, and this one has to go again: they go as one, the newer winning. */
  const foldNewerInto = (entry: Entry<K>) => {
    const newer = entries.slice(entries.indexOf(entry) + 1).find((other) => !other.sending && other.op.kind === entry.op.kind && other.op.id === entry.op.id);
    if (!newer || newer.op.type !== 'patch' || entry.op.type === 'delete') return;
    entry.op = { ...entry.op, body: { ...entry.op.body, ...newer.op.body } };
    entries = entries.filter((other) => other !== newer);
  };

  const transmit = async (batch: Entry<K>[]): Promise<void> => {
    batch.forEach((entry) => {
      entry.sending = true;
    });
    let failed = false;
    await Promise.all(
      batch.map(async (entry) => {
        const outcome = await send(entry.op, failures).catch((): SaveOutcome => 'retry');
        entry.sending = false;
        if (outcome === 'retry') {
          failed = true;
          foldNewerInto(entry);
          return;
        }
        entries = entries.filter((other) => other !== entry);
        if (outcome === 'rejected') onRejected(entry.op);
      })
    );
    failures = failed ? failures + 1 : 0;
    announce();
    releaseSettled();
    schedule();
  };

  function schedule(): void {
    clearTimeout(timer);
    if (entries.length === 0 || sending()) return;
    const now = Date.now();
    const wait = failures > 0 ? RETRY_MS[Math.min(failures, RETRY_MS.length) - 1] : Math.max(0, Math.min(...entries.map((entry) => entry.due)) - now);
    timer = setTimeout(() => void transmit(nextBatch(Date.now())), wait);
  }

  /** Sends what is due without waiting for a timer, unless a failure has the queue pausing. */
  const pump = () => {
    if (sending() || failures > 0) return schedule();
    const batch = nextBatch(Date.now());
    if (batch.length > 0) void transmit(batch);
    else schedule();
  };

  const add = (op: SaveOp<K>, delay: number) => {
    entries.push({ op, due: Date.now() + delay, sending: false });
    revision += 1;
    announce();
    pump();
  };

  const forget = (kind: K, id: string) => {
    const dropped = waitingFor(kind, id);
    entries = entries.filter((entry) => !dropped.includes(entry));
    announce();
    return dropped;
  };

  return {
    create: (kind, id, body) => add({ type: 'create', kind, id, body }, 0),
    patch: (kind, id, body) => {
      const last = waitingFor(kind, id).at(-1);
      if (!last || last.op.type === 'delete') return add({ type: 'patch', kind, id, body }, SAVE_DELAY_MS);
      last.op = { ...last.op, body: { ...last.op.body, ...body } };
      if (last.op.type === 'patch') last.due = Date.now() + SAVE_DELAY_MS;
      revision += 1;
      schedule();
    },
    remove: (kind, id) => {
      const dropped = forget(kind, id);
      revision += 1;
      const neverLeft = dropped.some((entry) => entry.op.type === 'create') && !dropped.some((entry) => entry.op.type === 'delete');
      if (neverLeft) return schedule();
      add({ type: 'delete', kind, id }, 0);
    },
    forget: (kind, id) => {
      forget(kind, id);
      schedule();
    },
    sendNow: () => {
      const waiting = entries.filter((entry) => !entry.sending);
      if (waiting.length > 0) void transmit(waiting);
    },
    settle: () => {
      if (entries.length === 0) return Promise.resolve();
      entries.forEach((entry) => {
        entry.due = 0;
      });
      const settled = new Promise<void>((resolve) => settling.push(resolve));
      if (!sending()) {
        failures = 0;
        void transmit(nextBatch(Date.now()));
      }
      return settled;
    },
    getStatus: () => status,
    getRevision: () => revision,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

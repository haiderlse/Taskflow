import { stubFetch, json, failure, type FetchCall } from './fetch';
import { SETTINGS, makeProjectSummary, makeTask } from './fixtures';
import type { Settings, Task } from '../shared/exec/schemas';
import type { Portfolio, Timeline } from '../shared/exec/recordViews';

/** What the board, the calendar and the dashboard tests share: a small portfolio on Friday 18 December 2026, and an API that answers for it. */

export const supply = makeProjectSummary({ name: 'Supply Chain', area: 'job' });
export const eluvo = makeProjectSummary({ name: 'Eluvo', area: 'business' });
export const old = makeProjectSummary({ name: 'Weekly Tasklist', status: 'archived' });

export const otif = makeTask({ title: 'Monday supplier OTIF send', status: 'later', projectId: supply.id, dueDate: '2026-12-14' });
export const forecast = makeTask({ title: 'Send the forecast', status: 'this_week', projectId: supply.id, dueDate: '2026-12-18' });
export const sellOut = makeTask({ title: 'Sell-out data from M&P', status: 'waiting', ownerName: 'Umair', projectId: supply.id, delegatedAt: '2026-11-27T05:00:00.000Z' });
export const logo = makeTask({ title: 'Approve the logo', status: 'later', projectId: eluvo.id, dueDate: '2026-12-25' });
export const capture = makeTask({ title: 'Reply to Ayaz on AGP', status: 'inbox' });
export const chore = makeTask({ title: 'Old weekly chore', status: 'later', projectId: old.id, dueDate: '2026-12-22' });
export const OPEN = [otif, forecast, sellOut, logo, capture, chore];

export const shipped = makeTask({ title: 'Send the price list', status: 'done', projectId: supply.id, closedAt: '2026-12-17T05:00:00.000Z' });
export const longAgo = makeTask({ title: 'Signed the lease', status: 'done', closedAt: '2026-10-01T05:00:00.000Z' });
export const DONE = [shipped, longAgo];

const milestone = (milestoneId: string, title: string, dueDate: string) => ({ milestoneId, title, status: 'active' as const, kind: 'milestone' as const, decision: null, startDate: dueDate, dueDate, from: dueDate, to: dueDate });
export const TIMELINE: Timeline = {
  from: '2026-11-29',
  to: '2027-01-02',
  today: '2026-12-18',
  rows: [{ projectId: supply.id, name: 'Supply Chain', area: 'job', rag: 'none', bars: [milestone('60000000-0000-4000-8000-00000000aaaa', 'Pilot live', '2026-12-21')], taskBars: [], dots: [] }],
};

/** Friday 18 December 2026, 10:00 in Karachi: the instant the tests freeze the clock at. */
export const FRIDAY = new Date('2026-12-18T05:00:00Z');

type Options = { portfolio?: Portfolio; open?: Task[]; settings?: Settings; refuse?: string };

/** `refuse` makes every change of a task fail with that message, the way the server words a refusal. */
export function viewsApi({ portfolio = { today: '2026-12-18', areas: [] }, open = OPEN, settings = SETTINGS, refuse }: Options = {}): FetchCall[] {
  let store = [...open];
  return stubFetch((url, init) => {
    const method = init?.method ?? 'GET';
    const parsed = new URL(url, 'http://local');
    const path = parsed.pathname;
    if (path.endsWith('/settings')) return json(settings);
    if (path.endsWith('/portfolio')) return json(portfolio);
    if (path.endsWith('/projects')) return json([supply, eluvo, old]);
    if (path.endsWith('/timeline')) return json(TIMELINE);
    if (path.endsWith('/tasks/sources')) return json([]);
    if (path.endsWith('/tasks') && method === 'GET') return json(parsed.searchParams.get('status') === 'done' ? DONE : store);
    if (path.endsWith('/events')) return json([{ id: 'e0000000-0000-4000-8000-000000000001', kind: path.includes('/tasks/') ? 'status_changed' : 'changed', after: { status: 'this_week', dueDate: '2026-12-23' } }, { id: 'e0000000-0000-4000-8000-000000000002', kind: 'due_set', after: { dueDate: '2026-12-23' } }]);
    if (path.endsWith('/undo')) return json({ id: 'e0000000-0000-4000-8000-000000000009' }, 201);
    const id = path.split('/').at(-1) as string;
    if (method === 'PATCH') {
      if (refuse) return failure(400, 'VALIDATION', refuse);
      const patch = JSON.parse(String(init?.body)) as Partial<Task>;
      store = store.map((task) => (task.id === id ? { ...task, ...patch } : task)).filter((task) => task.status !== 'done');
      return json({ ...open.find((task) => task.id === id), ...patch });
    }
    if (path.includes('/tasks/')) return json({ task: store.find((task) => task.id === id), sources: [] });
    return json([]);
  });
}

export const patches = (calls: FetchCall[]): unknown[] => calls.filter((call) => call.method === 'PATCH').map((call) => call.body);

import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS } from '../test/fixtures';
import type { ProposalView } from '../shared/exec/accessSchemas';

afterEach(() => vi.unstubAllGlobals());

let counter = 0;
function makeProposal(overrides: Partial<ProposalView> = {}): ProposalView {
  counter += 1;
  return {
    id: `90000000-0000-4000-8000-${String(counter).padStart(12, '0')}`,
    actor: 'app:hermes',
    summary: 'Close task “Sign off the wording”',
    reason: 'Kiran replied on WhatsApp',
    request: { method: 'PATCH', path: '/tasks/abc', body: { status: 'done' } },
    status: 'pending',
    result: null,
    decisionReason: '',
    createdAt: '2026-12-13T05:32:00.000Z',
    decidedAt: null,
    target: 'task “Sign off the wording”',
    changes: [{ field: 'status', before: 'waiting', after: 'done' }],
    ...overrides,
  };
}

/** Answers the proposals list, the count and the settings; `decide` answers a POST. */
function serve(list: ProposalView[], decide: (url: string) => Response = () => json(makeProposal({ status: 'approved' }))) {
  return stubFetch((url, init) => {
    if (init?.method === 'POST') return decide(url);
    if (url.endsWith('/proposals/count')) return json({ pending: list.filter((proposal) => proposal.status === 'pending').length });
    if (url.includes('/proposals')) return json(list);
    return url.endsWith('/settings') ? json(SETTINGS) : json([]);
  });
}

const writes = (calls: ReturnType<typeof serve>) => calls.filter((call) => call.method !== 'GET');

describe('/proposals', () => {
  it('lists what is waiting, oldest first, with who, why and what would change', async () => {
    const newer = makeProposal({ summary: 'Move the due date of task “Renew the domain” from 2026-12-20 to none', createdAt: '2026-12-13T09:00:00.000Z', reason: '', changes: [{ field: 'dueDate', before: '2026-12-20', after: null }] });
    const older = makeProposal();
    serve([newer, older]);
    renderRoute('/proposals');
    expect(await screen.findByRole('heading', { level: 1, name: 'Proposals' })).toBeInTheDocument();
    const waiting = await screen.findByRole('region', { name: 'Waiting' });
    const rows = await within(waiting).findAllByRole('article');
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([older.summary, 'Move the due date of task “Renew the domain” from Sun 20 Dec to none']);
    expect(rows[0]).toHaveTextContent('app:hermes · Sun 13 Dec 10:32');
    expect(rows[0]).toHaveTextContent('Why: Kiran replied on WhatsApp');
    expect(rows[0]).toHaveTextContent('About task “Sign off the wording”');
    expect(rows[0]).toHaveTextContent('status: waiting → done');
    expect(rows[1]).toHaveTextContent('dueDate: Sun 20 Dec → none');
    expect(rows[1]).not.toHaveTextContent('Why:');
  });

  it('approves a proposal and says it was done', async () => {
    const proposal = makeProposal();
    const calls = serve([proposal]);
    renderRoute('/proposals');
    await userEvent.click(await screen.findByRole('button', { name: `Approve: ${proposal.summary}` }));
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/proposals/${proposal.id}/approve`, method: 'POST', body: { reason: '' } }]));
    expect(await screen.findByText('Approved and done.')).toBeInTheDocument();
  });

  it('says so when an approved change could not be carried out, and when it was already decided', async () => {
    const proposal = makeProposal();
    serve([proposal], () => json(makeProposal({ status: 'failed', result: { status: 409, body: { success: false, error: 'only an inbox item can be deleted; kill it instead', code: 'DELETE_NOT_ALLOWED' } } })));
    const first = renderRoute('/proposals');
    await userEvent.click(await screen.findByRole('button', { name: `Approve: ${proposal.summary}` }));
    expect(await screen.findByText('Approved, but it could not be done: only an inbox item can be deleted; kill it instead')).toBeInTheDocument();
    first.unmount();

    vi.unstubAllGlobals();
    serve([proposal], () => failure(409, 'CONFLICT', 'this proposal has already been decided'));
    renderRoute('/proposals');
    await userEvent.click(await screen.findByRole('button', { name: `Approve: ${proposal.summary}` }));
    expect(await screen.findByText('Could not approve that: this proposal has already been decided')).toBeInTheDocument();
  });

  it('rejects with a reason after a second step, and can back out', async () => {
    const proposal = makeProposal();
    const calls = serve([proposal], () => json(makeProposal({ status: 'rejected' })));
    renderRoute('/proposals');
    await userEvent.click(await screen.findByRole('button', { name: `Reject: ${proposal.summary}` }));
    const form = screen.getByRole('form', { name: `Reject: ${proposal.summary}` });
    await userEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(writes(calls)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: `Reject: ${proposal.summary}` }));
    await userEvent.type(screen.getByLabelText('Why not (optional)'), ' Not yet, she has not signed ');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm reject' }));
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/proposals/${proposal.id}/reject`, method: 'POST', body: { reason: 'Not yet, she has not signed' } }]));
    expect(await screen.findByText('Rejected.')).toBeInTheDocument();
  });

  it('shows what was decided, with the reason and why a failed one failed', async () => {
    serve([
      makeProposal({ status: 'approved', summary: 'Close task “A”', decidedAt: '2026-12-13T06:00:00.000Z' }),
      makeProposal({ status: 'rejected', summary: 'Delete milestone “B”', decisionReason: 'still needed', decidedAt: '2026-12-13T06:00:00.000Z' }),
      makeProposal({ status: 'failed', summary: 'Delete task “C”', decidedAt: '2026-12-13T06:00:00.000Z', result: { status: 409, body: { error: 'kill it instead' } } }),
      makeProposal({ status: 'failed', summary: 'Delete task “D”', decidedAt: '2026-12-13T06:00:00.000Z', result: { status: 500, body: 'oops' } }),
    ]);
    renderRoute('/proposals');
    expect(await screen.findByText('Nothing is waiting for you.')).toBeInTheDocument();
    const rows = within(screen.getByRole('region', { name: 'Decided' })).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Approved: Close task “A”');
    expect(rows[1]).toHaveTextContent('Rejected: Delete milestone “B”');
    expect(rows[1]).toHaveTextContent('Sun 13 Dec 11:00 · still needed');
    expect(rows[2]).toHaveTextContent('Could not be done: kill it instead');
    expect(rows[3]).toHaveTextContent('Could not be done: the change was refused');
  });

  it('says when the target is gone, shows lists as text, and offers a retry when the queue cannot be read', async () => {
    serve([makeProposal({ target: null, changes: [{ field: 'people', before: [], after: [{ name: 'Kiran', role: '' }] }] })]);
    const first = renderRoute('/proposals');
    const row = await screen.findByRole('article');
    expect(row).toHaveTextContent('The item this is about no longer exists.');
    expect(row).toHaveTextContent('people: [] → [{"name":"Kiran","role":""}]');
    first.unmount();

    vi.unstubAllGlobals();
    stubFetch((url) => (url.includes('/proposals') ? failure(500, 'INTERNAL', 'internal server error') : json(SETTINGS)));
    renderRoute('/proposals');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the proposals: internal server error');
  });
});

describe('the proposals badge', () => {
  it('links to the queue with the number waiting, and is absent when none are or the count fails', async () => {
    serve([makeProposal(), makeProposal()]);
    const first = renderRoute('/proposals');
    const badge = (await screen.findAllByRole('link', { name: '2 proposals waiting' }))[0];
    expect(badge).toHaveAttribute('href', '/proposals');
    expect(badge).toHaveTextContent('2 proposals');
    first.unmount();

    vi.unstubAllGlobals();
    serve([makeProposal()]);
    const second = renderRoute('/proposals');
    expect((await screen.findAllByRole('link', { name: '1 proposal waiting' }))[0]).toHaveTextContent('1 proposal');
    second.unmount();

    vi.unstubAllGlobals();
    serve([]);
    const third = renderRoute('/proposals');
    await screen.findByText('Nothing is waiting for you.');
    expect(screen.queryByRole('link', { name: /waiting/ })).toBeNull();
    third.unmount();

    vi.unstubAllGlobals();
    stubFetch((url) => (url.endsWith('/proposals/count') ? failure(500, 'INTERNAL', 'internal server error') : url.endsWith('/settings') ? json(SETTINGS) : json([])));
    renderRoute('/proposals');
    await screen.findByText('Nothing is waiting for you.');
    expect(screen.queryByRole('link', { name: /waiting/ })).toBeNull();
    expect(within(screen.getByRole('navigation', { name: 'Primary' })).getAllByRole('link')).toHaveLength(10);
  });
});

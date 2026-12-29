import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json, failure } from '../test/fetch';
import { SETTINGS, makeBrief, makeMilestone, makeMustShip, makeOutcome, makeProject, makeTask, makeUpdate } from '../test/fixtures';
import type { Project } from '../shared/exec/schemas';
import type { Brief } from '../shared/exec/recordViews';

afterEach(() => vi.unstubAllGlobals());

type Page = { project: Project; brief?: Brief; outcomes?: unknown[]; mustShips?: unknown };

/** Answers every read the project page makes; writes answer with the project. */
function servePage({ project, brief = makeBrief({ project }), outcomes = [], mustShips = json([]) }: Page) {
  return stubFetch((url, init) => {
    if (url.endsWith('/settings')) return json(SETTINGS);
    if (init?.method && init.method !== 'GET') return json(url.includes('/must-ships') ? makeMustShip() : project, init.method === 'POST' ? 201 : 200);
    if (url.includes('/must-ships')) return mustShips as Response;
    if (url.endsWith('/brief')) return json(brief);
    if (url.endsWith('/sources')) return json([]);
    if (url.endsWith('/updates')) return json([makeUpdate({ projectId: project.id, kind: 'decision', body: 'Taskflow replaces Asana' })]);
    if (url.includes('/history')) return json({ events: [], names: {} });
    return json({ project, outcomes, tasks: [] });
  });
}

const eluvo = () =>
  makeProject({
    name: 'Eluvo',
    area: 'partner',
    rag: 'amber',
    goal: 'Open to the public',
    why: 'The pilot proves the model',
    nextMove: 'Kiran signs off the wording',
    people: [{ name: 'Kiran', role: 'partner, coach' }],
    links: [{ label: 'live', url: 'https://eluvo.theclarus.org' }, { label: 'repo', url: '/mnt/clarus_nvme/Eluvo' }],
    notes: 'Invite code only',
  });

describe('/projects/:id', () => {
  it('shows the status and the next step on top, and the brief under About', async () => {
    const project = eluvo();
    servePage({ project });
    renderRoute(`/projects/${project.id}?tab=about`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Eluvo' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All projects' })).toHaveAttribute('href', '/projects');
    const top = screen.getByRole('region', { name: 'Where it stands' });
    expect(within(top).getByText('Amber')).toBeInTheDocument();
    expect(top).toHaveTextContent('Partner');
    expect(top).toHaveTextContent('Next: Kiran signs off the wording');
    const brief = screen.getByRole('region', { name: 'Brief' });
    expect(brief).toHaveTextContent('Open to the public');
    expect(brief).toHaveTextContent('The pilot proves the model');
    expect(brief).toHaveTextContent('Kiran (partner, coach)');
    const live = within(brief).getByRole('link', { name: 'live' });
    expect(live).toHaveAttribute('href', 'https://eluvo.theclarus.org');
    expect(live).toHaveAttribute('rel', 'noreferrer noopener');
    // A folder on this machine is text, not a link the browser would resolve against the site.
    expect(within(brief).queryByRole('link', { name: /repo/ })).toBeNull();
    expect(brief).toHaveTextContent('repo /mnt/clarus_nvme/Eluvo');
    expect(within(brief).getByRole('link', { name: 'Brief as markdown' })).toHaveAttribute('href', `/api/exec/projects/${project.id}/brief?format=md`);
  });

  it('draws nothing that is not set, and names it once', async () => {
    const project = makeProject({ name: 'Scout' });
    servePage({ project });
    renderRoute(`/projects/${project.id}?tab=about`);
    const brief = await screen.findByRole('region', { name: 'Brief' });
    expect(within(brief).queryByText('Not set')).toBeNull();
    expect(within(brief).queryByText('Goal')).toBeNull();
    expect(within(brief).getByText('Still to set: vision, goal, success criteria, owner, target date, milestones, gates.')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Where it stands' })).getByText('No RAG')).toBeInTheDocument();
  });

  it('edits the brief in place and sends only what changed, with the reason for a RAG change', async () => {
    const project = eluvo();
    const calls = servePage({ project });
    renderRoute(`/projects/${project.id}?tab=about`);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit brief' }));
    const form = screen.getByRole('form', { name: 'Edit brief' });
    expect(within(form).queryByLabelText(/Why the RAG changed/)).toBeNull();
    await userEvent.selectOptions(within(form).getByLabelText('RAG'), 'Red');
    await userEvent.type(within(form).getByLabelText(/Why the RAG changed/), 'Sign-off slipped a week');
    const goal = within(form).getByLabelText('Goal');
    await userEvent.clear(goal);
    await userEvent.type(goal, 'Open to the public in January');
    const people = within(form).getByLabelText(/^People/);
    await userEvent.type(people, '{enter}Kim');
    const links = within(form).getByLabelText(/^Links/);
    await userEvent.clear(links);
    await userEvent.type(links, 'launch doc https://docs.example.org/launch');
    await userEvent.click(within(form).getByRole('button', { name: 'Save brief' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')).toEqual({
        url: `/api/exec/projects/${project.id}`,
        method: 'PATCH',
        body: {
          rag: 'red',
          goal: 'Open to the public in January',
          people: [{ name: 'Kiran', role: 'partner, coach' }, { name: 'Kim', role: '' }],
          links: [{ label: 'launch doc', url: 'https://docs.example.org/launch' }],
          reason: 'Sign-off slipped a week',
        },
      })
    );
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Edit brief' })).toBeNull());
  });

  it('refuses a link that is not a web address or a folder, and sends nothing', async () => {
    const project = eluvo();
    const calls = servePage({ project });
    renderRoute(`/projects/${project.id}?tab=about`);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit brief' }));
    const links = screen.getByLabelText(/^Links/);
    await userEvent.clear(links);
    await userEvent.type(links, 'click javascript:alert(1)');
    await userEvent.click(screen.getByRole('button', { name: 'Save brief' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Each link needs a label, a space, then an address starting with https://, http:// or /.');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('closes the form without a request when nothing changed, and Cancel drops the edits', async () => {
    const project = eluvo();
    const calls = servePage({ project });
    renderRoute(`/projects/${project.id}?tab=about`);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit brief' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save brief' }));
    expect(screen.queryByRole('form', { name: 'Edit brief' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Edit brief' }));
    await userEvent.type(screen.getByLabelText('Goal'), ' soon');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('region', { name: 'Brief' })).toHaveTextContent('Open to the public');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('keeps tasks, plan and everything else on a tab each', async () => {
    const project = eluvo();
    const milestone = makeMilestone({ projectId: project.id, title: 'Coach sign-off', dueDate: '2026-12-18', status: 'active' });
    const owed = makeTask({ projectId: project.id, milestoneId: milestone.id, title: 'Sign off the wording', status: 'waiting', ownerName: 'Kiran' });
    const brief = makeBrief({
      project,
      milestones: [{ milestone, done: 1, total: 2, openTasks: [owed] }],
      otherTasks: [makeTask({ projectId: project.id, title: 'Renew the domain', status: 'later', repeat: 'monthly:31' })],
      owedToMe: [owed],
    });
    const outcomes = [{ ...makeOutcome({ title: 'Delivery plan confirmed' }), weekStartDate: '2026-09-20' }];
    servePage({ project, brief, outcomes });
    renderRoute(`/projects/${project.id}`);
    const tabs = await screen.findByRole('navigation', { name: 'Project pages' });
    expect(within(tabs).getAllByRole('link').map((link) => link.textContent)).toEqual(['Tasks', 'Plan', 'About', 'Canvas']);
    expect(within(tabs).getByRole('link', { name: 'Tasks' })).toHaveAttribute('aria-current', 'page');
    expect(within(tabs).getByRole('link', { name: 'Canvas' })).toHaveAttribute('href', `/projects/${project.id}/canvas`);

    // Tasks: in no milestone, then by milestone, then what others owe, each task once.
    expect(await screen.findByRole('region', { name: 'Tasks' })).toHaveTextContent('Renew the domainLater · Monthly on the last day');
    expect(screen.getByRole('region', { name: 'Coach sign-off' })).toHaveTextContent('1 of 2 done');
    expect(within(screen.getByRole('region', { name: 'Owed to me' })).getByText('Sign off the wording')).toBeInTheDocument();
    expect(screen.getAllByText('Sign off the wording')).toHaveLength(1);

    await userEvent.click(within(tabs).getByRole('link', { name: 'Plan' }));
    expect(await screen.findByRole('region', { name: 'Coach sign-off' })).toHaveTextContent('due Fri 18 Dec');
    expect(screen.getByRole('link', { name: 'Gantt chart' })).toHaveAttribute('href', `/projects/${project.id}/gantt`);
    expect(screen.queryByRole('region', { name: 'Tasks' })).toBeNull();

    await userEvent.click(within(tabs).getByRole('link', { name: 'About' }));
    expect(await within(await screen.findByRole('region', { name: 'Updates' })).findByText('Taskflow replaces Asana')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Outcomes' })).getByText('Week 39 · Delivery plan confirmed')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'History' })).toBeInTheDocument();
  });

  it('saves the context when focus leaves it', async () => {
    const project = eluvo();
    const calls = servePage({ project });
    renderRoute(`/projects/${project.id}?tab=about`);
    const context = await screen.findByRole('textbox', { name: 'Context' });
    expect(context).toHaveValue('Invite code only');
    await userEvent.clear(context);
    await userEvent.type(context, 'Invite code until sign-off');
    fireEvent.blur(context);
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ notes: 'Invite code until sign-off' }));
  });

  it('keeps the rest of the page when milestones cannot be read', async () => {
    const project = eluvo();
    stubFetch((url) =>
      url.endsWith('/settings') ? json(SETTINGS) : url.endsWith('/brief') ? failure(500, 'INTERNAL', 'internal server error') : url.includes('/must-ships') || url.endsWith('/updates') ? json([]) : url.includes('/history') ? json({ events: [], names: {} }) : json({ project, outcomes: [], tasks: [] })
    );
    renderRoute(`/projects/${project.id}?tab=about`);
    expect(await screen.findByText('Could not load milestones and tasks: internal server error')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Brief' })).toHaveTextContent('Open to the public');
  });

  it('says so when the project does not exist', async () => {
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : failure(404, 'NOT_FOUND', 'no such project')));
    renderRoute('/projects/nope');
    expect(await screen.findByText('That project does not exist.')).toBeInTheDocument();
  });

  it('does not claim the project is gone when the request fails for another reason', async () => {
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : failure(500, 'INTERNAL', 'internal server error')));
    renderRoute('/projects/some-id');
    expect(await screen.findByText('Could not load the project: internal server error')).toBeInTheDocument();
    expect(screen.queryByText('That project does not exist.')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All projects' })).toHaveAttribute('href', '/projects');
  });

  it('lists what waits to be finished and adds one to the project', async () => {
    const project = makeProject({ name: 'Supply plan' });
    const calls = servePage({ project, mustShips: json([makeMustShip({ title: 'Price list approved', date: null, projectId: project.id })]) });
    renderRoute(`/projects/${project.id}?tab=about`);
    const region = await screen.findByRole('region', { name: 'Things to finish next' });
    expect(await within(region).findByText('Price list approved')).toBeInTheDocument();
    expect(calls.find((c) => c.url.includes('/must-ships'))?.url).toBe(`/api/exec/must-ships?date=none&status=planned&project=${project.id}`);
    await userEvent.type(within(region).getByLabelText('One thing to finish'), 'Delivery tracker sent');
    await userEvent.click(within(region).getByRole('button', { name: 'Add it' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ title: 'Delivery tracker sent', definitionOfDone: '', outcomeId: null, context: 'work', date: null, projectId: project.id })
    );
  });

  it('says so when the candidates cannot be read instead of showing an empty list', async () => {
    const project = makeProject({ name: 'Supply plan' });
    servePage({ project, mustShips: failure(500, 'INTERNAL', 'internal server error') });
    renderRoute(`/projects/${project.id}?tab=about`);
    const region = await screen.findByRole('region', { name: 'Things to finish next' });
    expect(await within(region).findByRole('alert')).toHaveTextContent('Could not load candidates: internal server error');
    expect(within(region).queryByText(/Nothing waiting/)).toBeNull();
  });

  it('says which goals the project supports, each linking to Goals, and nothing when it supports none', async () => {
    const project = eluvo();
    const goals = [
      { id: 'c0000000-0000-4000-8000-000000000001', title: 'Launch the Harbour range', status: 'on_track' as const },
      { id: 'c0000000-0000-4000-8000-000000000002', title: 'Ship the app', status: 'none' as const },
    ];
    servePage({ project, brief: makeBrief({ project, goals }) });
    const first = renderRoute(`/projects/${project.id}?tab=about`);
    const line = await screen.findByLabelText('Goals this project supports');
    expect(line).toHaveTextContent('Supports: Launch the Harbour range (on track) · Ship the app');
    expect(within(line).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/goals', '/goals']);
    first.unmount();
    vi.unstubAllGlobals();
    servePage({ project });
    renderRoute(`/projects/${project.id}?tab=about`);
    await screen.findByRole('region', { name: 'Linked notes' });
    expect(screen.queryByLabelText('Goals this project supports')).toBeNull();
  });

  it('lists the notes tied to the project, each opening on the Notes screen', async () => {
    const project = eluvo();
    const note = { id: 'b0000000-0000-4000-8000-0000000000aa', kind: 'decision' as const, title: 'Go with Orchard', date: '2026-12-10' };
    servePage({ project, brief: makeBrief({ project, linkedNotes: [note] }) });
    renderRoute(`/projects/${project.id}?tab=about`);
    const notes = await screen.findByRole('region', { name: 'Linked notes' });
    expect(within(notes).getByRole('link', { name: 'Go with Orchard' })).toHaveAttribute('href', `/notes?note=${note.id}`);
    expect(notes).toHaveTextContent('Go with Orchard · Decision · Thu 10 Dec');
  });

  it('shows and ticks the success criteria, and sends the vision, owner and dates from the brief form', async () => {
    const project = makeProject({ name: 'Shop', successCriteria: [{ text: '100 orders a day', met: false }, { text: 'Licence held', met: true }] });
    const calls = servePage({ project });
    const patches = () => calls.filter((call) => call.method === 'PATCH').map((call) => call.body);
    renderRoute(`/projects/${project.id}?tab=about`);
    const brief = await screen.findByRole('region', { name: 'Brief' });
    expect(brief).toHaveTextContent('1 of 2 met');
    await userEvent.click(within(brief).getByRole('checkbox', { name: '100 orders a day' }));
    await waitFor(() => expect(patches()).toEqual([{ successCriteria: [{ text: '100 orders a day', met: true }, { text: 'Licence held', met: true }] }]));

    await userEvent.click(within(brief).getByRole('button', { name: 'Edit brief' }));
    const form = screen.getByRole('form', { name: 'Edit brief' });
    await userEvent.type(within(form).getByLabelText(/^Vision/), 'A shop people trust');
    await userEvent.type(within(form).getByLabelText(/^Success criteria/), '{Enter}Rent under 500k');
    await userEvent.type(within(form).getByLabelText('Owner'), 'Sara');
    fireEvent.change(within(form).getByLabelText('Start date'), { target: { value: '2027-04-01' } });
    fireEvent.change(within(form).getByLabelText('Target date'), { target: { value: '2027-03-31' } });
    await userEvent.click(within(form).getByRole('button', { name: 'Save brief' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('The start is after the target date.');
    fireEvent.change(within(form).getByLabelText('Start date'), { target: { value: '2027-01-01' } });
    await userEvent.click(within(form).getByRole('button', { name: 'Save brief' }));
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1]).toEqual({
      vision: 'A shop people trust',
      successCriteria: [{ text: '100 orders a day', met: false }, { text: 'Licence held', met: true }, { text: 'Rent under 500k', met: false }],
      ownerName: 'Sara',
      startDate: '2027-01-01',
      targetDate: '2027-03-31',
    });
  });
});

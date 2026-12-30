import { test, expect } from '@playwright/test';

/** A calendar date `days` from today in the app's default time zone. */
function dayFromToday(days: number): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
  const [year, month, day] = today.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

test('a project from nothing to the portfolio, its page, the timeline and its brief', async ({ page }) => {
  // Portfolio: create a project in an area.
  await page.goto('/projects');
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page.getByRole('button', { name: 'New project' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Eluvo launch');
  await page.getByLabel('Area').selectOption('partner');
  await page.getByRole('button', { name: 'Create project' }).click();
  const card = page.getByRole('list', { name: 'Projects' }).getByRole('article', { name: 'Eluvo launch' });
  await expect(card).toContainText('Partner');
  await expect(card).toContainText('0 open tasks');
  await card.getByRole('link').click();

  // Project page: fill in the brief, with a reason for the RAG.
  await expect(page.getByRole('heading', { level: 1, name: 'Eluvo launch' })).toBeVisible();
  const tab = (name: string) => page.getByRole('navigation', { name: 'Project pages' }).getByRole('link', { name }).click();
  await tab('About');
  await page.getByRole('button', { name: 'Edit brief' }).click();
  const form = page.getByRole('form', { name: 'Edit brief' });
  await form.getByLabel('Goal').fill('Open to the public with the privacy notice signed off');
  await form.getByLabel('Next move').fill('Kiran signs off the wording');
  await form.getByLabel('RAG').selectOption('amber');
  await form.getByLabel(/Why the RAG changed/).fill('Wording changed since 28 Nov');
  await form.getByLabel(/^People/).fill('Kiran, partner and coach');
  await form.getByRole('button', { name: 'Save brief' }).click();
  const brief = page.getByRole('region', { name: 'Brief' });
  await expect(page.getByRole('region', { name: 'Where it stands' })).toContainText('Amber');
  await expect(brief).toContainText('Kiran (partner and coach)');
  await expect(page.getByRole('region', { name: 'Updates' })).toContainText('RAG none → amber: Wording changed since 28 Nov');

  // Plan: a milestone. Tasks: two in it; one gets a due date, the other is closed.
  await tab('Plan');
  await page.getByRole('button', { name: 'Add milestone or gate' }).click();
  const newMilestone = page.getByRole('form', { name: 'Add milestone' });
  await newMilestone.getByLabel('Milestone').fill('Coach sign-off');
  await newMilestone.getByLabel('Starts').fill(dayFromToday(-2));
  await newMilestone.getByLabel('Due').fill(dayFromToday(5));
  await newMilestone.getByRole('button', { name: 'Add milestone' }).click();
  const milestone = page.getByRole('region', { name: 'Coach sign-off' });
  await milestone.getByLabel('Status of Coach sign-off').selectOption('active');
  await tab('Tasks');
  const newTask = milestone.getByRole('textbox', { name: 'New task in Coach sign-off' });
  await newTask.fill('Sign off the wording');
  await newTask.press('Enter');
  const row = (title: string) => milestone.getByRole('listitem').filter({ hasText: title });
  await expect(row('Sign off the wording')).toBeVisible();
  await newTask.fill('Agree the brand colours');
  await newTask.press('Enter');
  await expect(milestone).toContainText('0 of 2 done');
  await row('Sign off the wording').getByRole('button', { name: /Sign off/ }).click();
  const panel = page.getByRole('dialog', { name: 'Sign off the wording' });
  await panel.locator('input[type="date"]').first().fill(dayFromToday(3));
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toHaveCount(0);
  await row('Agree the brand colours').getByRole('button', { name: 'Mark done' }).click();
  // The list is read again once the pointer has left the circle.
  await page.mouse.move(5, 5);
  await expect(milestone).toContainText('1 of 2 done');

  // About: the update log and the history; undo brings the closed task back.
  await tab('About');
  await page.getByRole('textbox', { name: 'Update', exact: true }).fill('Taskflow replaces Asana for this project');
  await page.getByLabel('Kind of update').selectOption('decision');
  await page.getByRole('button', { name: 'Add update' }).click();
  await expect(page.getByRole('region', { name: 'Updates' }).getByRole('listitem').first()).toContainText('Decision');
  const history = page.getByRole('region', { name: 'History' });
  await history.getByRole('button', { name: 'Undo: Task “Agree the brand colours”: status later → done' }).click();
  await tab('Tasks');
  await expect(milestone).toContainText('0 of 2 done');
  await expect(row('Agree the brand colours')).toBeVisible();

  // The brief an agent reads says the same thing.
  const projectId = new URL(page.url()).pathname.split('/').pop();
  const markdown = await (await page.request.get(`/api/exec/projects/${projectId}/brief?format=md`)).text();
  expect(markdown).toContain('# Eluvo launch  ·  partner  ·  AMBER');
  expect(markdown).toContain('Next move: Kiran signs off the wording');
  expect(markdown).toMatch(/1\. Coach sign-off: due \w{3} \d+ \w{3}( \d{4})? · 0 of 2 done/);
  expect(markdown).toContain('decision (ali): Taskflow replaces Asana for this project');

  // Back on the portfolio the card has caught up.
  await page.getByRole('link', { name: 'All projects' }).click();
  await expect(card).toContainText('Amber');
  await expect(card).toContainText('Next: Kiran signs off the wording');
  await expect(card).toContainText('Coach sign-off: 0 of 2 done');
  await expect(card).toContainText('2 open tasks');
  await expect(card).toContainText('Updated today');

  // And the timeline shows the milestone as a bar and the due task as a dot.
  await page.getByRole('link', { name: 'Timeline' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Timeline' })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Eluvo launch: milestone Coach sign-off, .* active$/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Eluvo launch: task Sign off the wording, due / })).toBeVisible();
  // A vertical line has no width for Playwright's "visible", so check that it is drawn.
  await expect(page.getByRole('img', { name: /^Today, / })).toBeAttached();
  await page.getByRole('button', { name: 'Weeks' }).click();
  await expect(page.getByRole('img', { name: /^Eluvo launch: milestone Coach sign-off/ })).toBeVisible();
});

test('an app proposes closing a task; nothing moves until Ali approves it', async ({ page }) => {
  // A project of Ali's with one dated task in an active milestone, made through the API as the pages do.
  const api = async <T>(method: 'post' | 'patch', path: string, data: unknown, headers: Record<string, string> = {}) => {
    const res = await page.request[method](`/api/exec${path}`, { data, headers });
    return { status: res.status(), data: ((await res.json()) as { data: T }).data };
  };
  const { data: project } = await api<{ id: string }>('post', '/projects', { name: 'Distributor routes', context: 'work', area: 'partner' });
  const { data: milestone } = await api<{ id: string }>('post', `/projects/${project.id}/milestones`, { title: 'Price list agreed', dueDate: dayFromToday(6), status: 'active' });
  const { data: task } = await api<{ id: string }>('post', '/tasks', { title: 'Send the price list', context: 'work' });
  await api('patch', `/tasks/${task.id}`, { projectId: project.id, milestoneId: milestone.id, status: 'later', dueDate: dayFromToday(2) });

  // Ali hands an app a key in Settings; it is shown once.
  await page.goto('/settings');
  const keys = page.getByRole('region', { name: 'API keys' });
  await keys.getByLabel('App name').fill('hermes');
  await expect(keys.getByLabel('Scope')).toHaveValue('propose');
  await keys.getByRole('button', { name: 'Create key' }).click();
  const key = await keys.getByRole('textbox', { name: 'Key for hermes' }).inputValue();
  expect(key).toMatch(/^tf_/);
  await keys.getByRole('button', { name: 'I have copied it' }).click();
  await expect(keys.getByRole('list', { name: 'Keys' })).toContainText('hermes · app:hermes · propose');

  // The app adds an update at once, but closing the task is Ali's call: 202, and the task stays open.
  const asApp = { Authorization: `Bearer ${key}` };
  expect((await api('post', `/projects/${project.id}/updates`, { body: 'Price list sent to the distributor' }, asApp)).status).toBe(201);
  const proposed = await api<{ summary: string }>('patch', `/tasks/${task.id}`, { status: 'done', reason: 'The distributor confirmed receipt' }, asApp);
  expect(proposed.status).toBe(202);
  expect(proposed.data.summary).toBe('Close task “Send the price list”');

  await page.goto('/projects');
  const card = page.getByRole('list', { name: 'Projects' }).getByRole('article', { name: 'Distributor routes' });
  await expect(card).toContainText('Price list agreed: 0 of 1 done');
  await expect(card).toContainText('1 open task');

  // The header says something is waiting; the queue shows who, why and what would change.
  await page.getByRole('link', { name: '1 proposal waiting' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Proposals' })).toBeVisible();
  const proposal = page.getByRole('article', { name: 'Close task “Send the price list”' });
  await expect(proposal).toContainText('Hermes');
  await expect(proposal).toContainText('Why: The distributor confirmed receipt');
  await expect(proposal).toContainText('status: later → done');
  await proposal.getByRole('button', { name: 'Approve: Close task “Send the price list”' }).click();
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Decided' })).toContainText('Approved: Close task “Send the price list”');
  await expect(page.getByRole('link', { name: /proposals? waiting/ })).toHaveCount(0);

  // Now the card and the timeline have moved, and the history says whose decision it was.
  await page.goto('/projects');
  await expect(card).toContainText('Price list agreed: 1 of 1 done');
  await expect(card).toContainText('0 open tasks');
  await page.getByRole('link', { name: 'Timeline' }).click();
  await expect(page.getByRole('img', { name: /^Distributor routes: task Send the price list, due .*, done$/ })).toBeVisible();
  await page.goto(`/projects/${project.id}?tab=about`);
  await expect(page.getByRole('region', { name: 'History' })).toContainText('ali (proposed by app:hermes)');
  await expect(page.getByRole('region', { name: 'Updates' })).toContainText('Price list sent to the distributor');
});

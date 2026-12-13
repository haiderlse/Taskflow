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
  await expect(page.getByRole('heading', { level: 1, name: 'Portfolio' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Eluvo launch');
  await page.getByLabel('Area').selectOption('partner');
  await page.getByRole('button', { name: 'Create project' }).click();
  const card = page.getByRole('region', { name: 'Partner' }).getByRole('article', { name: 'Eluvo launch' });
  await expect(card).toContainText('No goal yet');
  await expect(card).toContainText('No updates yet');
  await card.getByRole('link', { name: 'Eluvo launch' }).click();

  // Project page: fill in the brief, with a reason for the RAG.
  await expect(page.getByRole('heading', { level: 1, name: 'Eluvo launch' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit brief' }).click();
  const form = page.getByRole('form', { name: 'Edit brief' });
  await form.getByLabel('Goal').fill('Open to the public with the privacy notice signed off');
  await form.getByLabel('Next move').fill('Kiran signs off the wording');
  await form.getByLabel('RAG').selectOption('amber');
  await form.getByLabel(/Why the RAG changed/).fill('Wording changed since 28 Nov');
  await form.getByLabel(/^People/).fill('Kiran, partner and coach');
  await form.getByRole('button', { name: 'Save brief' }).click();
  const brief = page.getByRole('region', { name: 'Brief' });
  await expect(brief).toContainText('Amber');
  await expect(brief).toContainText('Kiran (partner and coach)');
  await expect(page.getByRole('region', { name: 'Updates' })).toContainText('RAG none → amber: Wording changed since 28 Nov');

  // A milestone with two tasks; one gets a due date, the other is closed.
  await page.getByRole('button', { name: 'Add milestone' }).click();
  const newMilestone = page.getByRole('form', { name: 'Add milestone' });
  await newMilestone.getByLabel('Milestone').fill('Coach sign-off');
  await newMilestone.getByLabel('Starts').fill(dayFromToday(-2));
  await newMilestone.getByLabel('Due').fill(dayFromToday(5));
  await newMilestone.getByRole('button', { name: 'Add milestone' }).click();
  const milestone = page.getByRole('region', { name: 'Coach sign-off' });
  await milestone.getByLabel('Status of Coach sign-off').selectOption('active');
  const newTask = milestone.getByRole('textbox', { name: 'New task in Coach sign-off' });
  await newTask.fill('Sign off the wording');
  await newTask.press('Enter');
  await expect(milestone.getByRole('checkbox', { name: 'Done: Sign off the wording' })).toBeVisible();
  await newTask.fill('Agree the brand colours');
  await newTask.press('Enter');
  await expect(milestone.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '0 of 2 done');
  const due = milestone.getByLabel('Due date of Sign off the wording');
  await due.fill(dayFromToday(3));
  await due.blur();
  await milestone.getByRole('checkbox', { name: 'Done: Agree the brand colours' }).check();
  await expect(milestone.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '1 of 2 done');

  // The update log and the history; undo brings the closed task back.
  await page.getByRole('textbox', { name: 'Update', exact: true }).fill('Taskflow replaces Asana for this project');
  await page.getByLabel('Kind of update').selectOption('decision');
  await page.getByRole('button', { name: 'Add update' }).click();
  await expect(page.getByRole('region', { name: 'Updates' }).getByRole('listitem').first()).toContainText('Decision');
  const history = page.getByRole('region', { name: 'History' });
  await history.getByRole('button', { name: 'Undo: Task “Agree the brand colours”: status later → done' }).click();
  await expect(milestone.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '0 of 2 done');
  await expect(milestone.getByRole('checkbox', { name: 'Done: Agree the brand colours' })).toBeVisible();

  // The brief an agent reads says the same thing.
  const projectId = page.url().split('/').pop();
  const markdown = await (await page.request.get(`/api/exec/projects/${projectId}/brief?format=md`)).text();
  expect(markdown).toContain('# Eluvo launch  ·  partner  ·  AMBER');
  expect(markdown).toContain('Next move: Kiran signs off the wording');
  expect(markdown).toMatch(/1\. Coach sign-off: due \w{3} \d+ \w{3}( \d{4})? · 0 of 2 done/);
  expect(markdown).toContain('decision (ali): Taskflow replaces Asana for this project');

  // Back on the portfolio the card has caught up.
  await page.getByRole('link', { name: 'All projects' }).click();
  await expect(card).toContainText('Amber');
  await expect(card).toContainText('Open to the public with the privacy notice signed off');
  await expect(card).toContainText('Next: Kiran signs off the wording');
  await expect(card.getByRole('progressbar', { name: 'Coach sign-off progress' })).toHaveAttribute('aria-valuetext', '0 of 2 done');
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

import { test, expect } from '@playwright/test';

const day = (days: number) => {
  const [year, month, date] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date()).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
};

test('a project is run by its vision, success criteria, owner, dates and gates', async ({ page }, info) => {
  const project = (await (await page.request.post('/api/exec/projects', { data: { name: 'Second branch', context: 'work', area: 'business', goal: 'Open the second branch' } })).json()).data;
  await page.goto(`/projects/${project.id}?tab=about`);
  const brief = page.getByRole('region', { name: 'Brief' });
  await expect(brief).toContainText('Still to set: vision, success criteria, owner, target date, milestones, gates.');

  await page.getByRole('button', { name: 'Edit brief' }).click();
  const form = page.getByRole('form', { name: 'Edit brief' });
  await form.getByLabel(/^Vision/).fill('The pharmacy people trust first');
  await form.getByLabel(/^Success criteria/).fill('100 orders a day\nLicence held');
  await form.getByLabel('Owner').fill('Sara');
  await form.getByLabel('Start date').fill(day(-3));
  await form.getByLabel('Target date').fill(day(25));
  await form.getByRole('button', { name: 'Save brief' }).click();
  await brief.getByRole('checkbox', { name: 'Licence held' }).click();
  await expect(brief).toContainText('1 of 2 met');

  await page.getByRole('navigation', { name: 'Project pages' }).getByRole('link', { name: 'Plan' }).click();
  for (const [kind, title, due] of [['milestone', 'Fit-out', day(10)], ['gate', 'Sign the lease?', day(5)]] as const) {
    await page.getByRole('button', { name: 'Add milestone or gate' }).click();
    await page.getByLabel('Kind', { exact: true }).selectOption(kind);
    const add = page.getByRole('form', { name: `Add ${kind}` });
    await add.getByRole('textbox').first().fill(title);
    await add.getByLabel(kind === 'gate' ? 'Decide by' : 'Due').fill(due);
    await add.getByLabel('Owner').fill('Umair');
    await add.getByRole('button', { name: `Add ${kind}` }).click();
    await expect(page.getByRole('region', { name: title })).toContainText('Owner: Umair');
  }
  await page.screenshot({ path: info.outputPath('project.png'), fullPage: true });
  const tabs = page.getByRole('navigation', { name: 'Project pages' });
  await tabs.getByRole('link', { name: 'About' }).click();
  await expect(brief).toBeVisible();
  await expect(brief).not.toContainText('Still to set');
  await tabs.getByRole('link', { name: 'Plan' }).click();

  // The gate is a flag on the Gantt chart, and one row on the dashboard.
  await page.getByRole('link', { name: 'Gantt chart' }).click();
  await expect(page.getByRole('img', { name: /^Gate Sign the lease\?, .*not decided/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Target date/ })).toBeAttached();
  await page.screenshot({ path: info.outputPath('gantt.png') });
  await page.goto(`/dashboard?project=${project.id}`);
  const row = page.getByRole('row', { name: /Second branch/ });
  for (const text of ['Sara', '1 of 2', '0 of 2', 'Sign the lease?', 'Nothing']) await expect(row).toContainText(text);
  await page.screenshot({ path: info.outputPath('dashboard.png'), fullPage: true });

  // Hold keeps the gate open; go closes it.
  await page.getByRole('link', { name: 'Open the project' }).click();
  await tabs.getByRole('link', { name: 'Plan' }).click();
  const gate = page.getByRole('region', { name: 'Sign the lease?' });
  await gate.getByRole('button', { name: 'Hold' }).click();
  await expect(gate).toContainText('On hold');
  await gate.getByLabel('Why (optional)').fill('Rent agreed');
  await gate.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(gate).toContainText('Gate: Go');
  await gate.getByRole('button', { name: /Sign the lease/, expanded: false }).or(gate.getByText('Decided: ')).first().click();
  await page.goto('/projects/timeline');
  await expect(page.getByRole('img', { name: /Second branch: gate Sign the lease\?.*go$/ })).toBeVisible();

  // Put away, so the other journeys see the portfolio they expect.
  await page.request.patch(`/api/exec/projects/${project.id}`, { data: { status: 'archived' } });
});

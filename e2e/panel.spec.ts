import { test, expect } from '@playwright/test';

test('the side panel edits the title, project and notes, and they are still there after a reload', async ({ page, request }) => {
  const make = async (path: string, data: unknown) => ((await (await request.post(`/api/exec${path}`, { data })).json()) as { data: { id: string } }).data.id;
  const [from, to] = [await make('/projects', { name: 'Panel from', context: 'work' }), await make('/projects', { name: 'Panel to', context: 'work' })];
  const id = await make('/tasks', { title: 'Panel check', context: 'work' });
  await request.patch(`/api/exec/tasks/${id}`, { data: { status: 'later', projectId: from } });

  await page.goto(`/projects/${from}`);
  await page.getByRole('button', { name: /Panel check/ }).click();
  const panel = page.getByRole('dialog');
  await panel.getByRole('textbox', { name: 'Title' }).fill('Panel check, renamed');
  await expect(panel.getByText('Saved', { exact: true })).toBeVisible();
  await panel.getByRole('textbox', { name: 'Notes' }).fill('Ask for the price first.');
  await panel.getByRole('combobox', { name: 'Project' }).selectOption({ label: 'Panel to' });
  await expect(panel.getByRole('link', { name: 'Open Panel to' })).toBeVisible();
  // Closing at once still saves what was typed last.
  await panel.getByRole('textbox', { name: 'Notes' }).fill('Ask for the price first, then the date.');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await (await request.get(`/api/exec/tasks/${id}`)).json()).data.task).toMatchObject({ title: 'Panel check, renamed', projectId: to, notes: 'Ask for the price first, then the date.' });

  await page.goto(`/projects/${to}`);
  await page.getByRole('button', { name: /Panel check, renamed/ }).click();
  await expect(panel.getByRole('textbox', { name: 'Notes' })).toHaveValue('Ask for the price first, then the date.');

  // The tabs fit, so nothing of theirs scrolls.
  await page.keyboard.press('Escape');
  const tabs = page.getByRole('navigation', { name: 'Project pages' });
  expect(await tabs.evaluate((nav) => [getComputedStyle(nav).overflowY, nav.scrollWidth - nav.clientWidth])).toEqual(['visible', 0]);

  await request.patch(`/api/exec/tasks/${id}`, { data: { status: 'killed' } });
  for (const project of [from, to]) await request.patch(`/api/exec/projects/${project}`, { data: { status: 'archived' } });
});

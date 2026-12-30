import { test, expect } from '@playwright/test';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
const NAMES = ['Tick one', 'Tick two', 'Tick three', 'Tick four', 'Tick five'];

test('quick clicks on one spot finish one task, and its row stays until the pointer moves away', async ({ page, request }) => {
  const project = (await (await request.post('/api/exec/projects', { data: { name: 'Ticking check', context: 'work' } })).json()).data as { id: string };
  const ids: string[] = [];
  for (const [index, title] of NAMES.entries()) {
    const { data } = (await (await request.post('/api/exec/tasks', { data: { title, context: 'work' } })).json()) as { data: { id: string } };
    // The first one repeats: finishing it makes its next round, which must not slide under the pointer either.
    await request.patch(`/api/exec/tasks/${data.id}`, { data: { status: 'later', projectId: project.id, dueDate: today(), ...(index === 0 ? { repeat: 'daily' } : {}) } });
    ids.push(data.id);
  }
  const done = async () => {
    const all = (await (await request.get('/api/exec/tasks?status=done')).json()).data as { id: string; title: string }[];
    return all.filter((task) => ids.includes(task.id)).map((task) => task.title);
  };

  await page.goto(`/projects/${project.id}`);
  const list = page.getByRole('region', { name: 'Tasks' });
  const titles = list.getByTestId('task-title');
  await expect(titles).toHaveCount(5);
  const before = await titles.allTextContents();
  const row = list.getByRole('listitem').filter({ hasText: before[0] });
  const box = (await row.getByRole('button', { name: 'Mark done' }).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];

  for (let click = 0; click < 4; click += 1) {
    await page.mouse.click(x, y);
    await page.waitForTimeout(120);
  }
  // Longer than the shortest stay, with the pointer still there: nothing has moved, and more clicks change nothing.
  await page.waitForTimeout(2500);
  await page.mouse.click(x, y);
  await page.waitForTimeout(300);
  expect(await done()).toEqual([before[0]]);
  expect(await titles.allTextContents()).toEqual(before);
  await expect(page.getByRole('status').filter({ hasText: before[0] })).toHaveCount(1);

  // The pointer moves away and the row goes.
  await page.mouse.move(x + 500, 5);
  await expect.poll(async () => (await done()).length).toBe(1);
  await expect(titles.filter({ hasText: before[1] })).toBeVisible();
  await expect.poll(async () => (await titles.allTextContents())[0]).toBe(before[1]);

  // Two in a row: one message at a time, and it names the task.
  await list.getByRole('listitem').filter({ hasText: before[1] }).getByRole('button', { name: 'Mark done' }).click();
  await list.getByRole('listitem').filter({ hasText: before[2] }).getByRole('button', { name: 'Mark done' }).click();
  await expect(page.getByRole('status')).toHaveText([new RegExp(before[2])]);
  // Undo while the row is still there opens it again.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await done()).sort()).toEqual([before[0], before[1]].sort());
  await expect(list.getByRole('listitem').filter({ hasText: before[2] }).getByRole('button', { name: 'Mark done' })).toBeVisible();

  await request.patch(`/api/exec/projects/${project.id}`, { data: { status: 'archived' } });
  for (const id of ids) await request.patch(`/api/exec/tasks/${id}`, { data: { status: 'killed', repeat: null } });
});

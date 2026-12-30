import { test, expect } from '@playwright/test';

// A fixed browser clock makes Today's moment deterministic: Tuesday 2 March 2027, 09:00 in Karachi.
// The date is far from any week week.spec.ts plans, and one worker runs the files in order on one database.
const TUESDAY_0900 = new Date('2027-03-02T04:00:00Z');
const DATE = '2027-03-02';
const NUDGE = 'This sounds like an activity. What will exist when it is finished?';
const SECONDARIES = ['Price list sent to Hilal', 'Dashboard numbers checked', 'Venue booked for the offsite'];
const DEFAULT_SCHEDULE = {
  workDays: [1, 2, 3, 4, 5],
  deepWorkStart: '08:35',
  deepWorkMinutes: 90,
  shutdownTime: '17:00',
  officeStart: '08:15',
  officeEnd: '18:00',
  buildBlocks: [
    { weekday: 2, start: '06:30', minutes: 50 },
    { weekday: 4, start: '06:30', minutes: 50 },
    { weekday: 6, start: '09:00', minutes: 180 },
  ],
};

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(TUESDAY_0900);
});

// The schedule journey edits settings; restoring them here means a failure cannot knock on to week.spec.ts.
test.afterAll(async ({ request }) => {
  const restored = await request.put('/api/exec/settings', { data: DEFAULT_SCHEDULE });
  expect(restored.status()).toBe(200);
});

test('picks one thing to finish, refuses a second, and holds two more', async ({ page, request }) => {
  for (const title of SECONDARIES) await request.post('/api/exec/tasks', { data: { title, context: 'work' } });

  await page.goto('/');
  const choose = page.getByRole('region', { name: 'One thing' });
  await expect(choose.getByRole('textbox', { name: 'Pick one thing to finish today' })).toBeVisible();
  await choose.getByRole('button', { name: 'More choices' }).click();
  const title = choose.getByLabel('One thing to finish', { exact: true });
  await title.fill('Follow up with suppliers');
  await expect(choose.getByRole('note')).toHaveText(NUDGE);
  await title.fill('Delivery tracker sent to the top 20');
  await choose.getByLabel('Definition of done').fill('Sent and acknowledged by all 20');
  await choose.getByRole('button', { name: 'Pick this' }).click();

  await expect(choose).toContainText('Finish today: Delivery tracker sent to the top 20');
  await expect(choose.getByRole('link', { name: 'Focus on it' })).toHaveAttribute('href', '/focus');

  const second = await request.post('/api/exec/must-ships', { data: { title: 'Another one', context: 'work', date: DATE } });
  expect(second.status()).toBe(409);
  expect((await second.json()).code).toBe('DAY_TAKEN');

  const secondary = page.getByRole('region', { name: 'Secondary' });
  for (const name of SECONDARIES.slice(0, 2)) {
    await secondary.getByRole('button', { name: 'Add a second thing for today' }).click();
    await secondary.getByRole('list', { name: 'Choose a second thing' }).getByRole('button', { name }).click();
    await expect(secondary.getByRole('checkbox', { name })).toBeVisible();
  }
  await expect(secondary.getByRole('button', { name: 'Add a second thing for today' })).toHaveCount(0);

  const tasks = (await (await request.get('/api/exec/tasks')).json()).data as { id: string; title: string }[];
  const ids = SECONDARIES.map((name) => tasks.find((task) => task.title === name)?.id);
  const third = await request.put(`/api/exec/days/${DATE}/slots`, { data: { taskIds: ids } });
  expect(third.status()).toBe(400);
  expect((await third.json()).code).toBe('SLOT_LIMIT');
});

test('moves through the day: the build work before the office, the shutdown after its time', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-03-02T01:00:00Z'));
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'One thing' })).toContainText('Build block 06:30, 50 min');

  await page.clock.setFixedTime(new Date('2027-03-02T12:30:00Z'));
  await page.reload();
  await expect(page.getByRole('main').getByRole('link', { name: 'Close the day' })).toHaveAttribute('href', '/shutdown');
  await expect(page.getByRole('region', { name: 'One thing' })).toContainText('Delivery tracker sent to the top 20');
});

test('edits the schedule and Today follows it', async ({ page }) => {
  await page.goto('/settings');
  // The box itself is hidden behind its pill, which is what a person presses.
  await page.locator('label').filter({ hasText: 'Tuesday' }).click();
  await expect(page.getByRole('checkbox', { name: 'Tuesday' })).not.toBeChecked();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();

  await page.goto('/');
  // A day off belongs to the build work, so the office one steps aside.
  await expect(page.getByRole('region', { name: 'One thing' })).toContainText('Build block 06:30, 50 min');
  await expect(page.getByText('Delivery tracker sent to the top 20')).toHaveCount(0);
});

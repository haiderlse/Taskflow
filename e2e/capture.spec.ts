import { test, expect, devices } from '@playwright/test';
import { BASE_URL } from './ports';

const CAPTURED = 'Added to the Inbox: "Call the supplier"';

test('a capture on the phone appears in the desktop Inbox when its tab regains focus', async ({ page, browser }) => {
  await page.goto('/inbox');
  await expect(page.getByText('Inbox zero.')).toBeVisible();

  const phone = await browser.newContext({ ...devices['Pixel 7'], baseURL: BASE_URL });
  const phonePage = await phone.newPage();
  await phonePage.goto('/capture');
  await phonePage.getByRole('textbox', { name: 'Task name' }).fill('Call the supplier');
  await phonePage.keyboard.press('Enter');
  await expect(phonePage.getByText(CAPTURED)).toBeVisible();
  await expect(phonePage.getByText(/1 in the Inbox/)).toBeVisible();
  await expect(phonePage.getByRole('list', { name: 'Last added' })).toContainText('Call the supplier');
  await phone.close();

  // TanStack Query's focus manager listens for visibilitychange on the window.
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('option').filter({ hasText: 'Call the supplier' })).toBeVisible();
  await expect(page.getByText(/^1 to decide/)).toBeVisible();

  // Leave the inbox empty for the next journey.
  await page.keyboard.press('x');
  await expect(page.getByText('Inbox zero.')).toBeVisible();
});

test('adds from Today and decides them with the keys', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('button', { name: 'Add task' }).or(page.getByRole('button', { name: 'Add task' })).first().click();
  const bar = page.getByRole('textbox', { name: 'Task name' });
  await page.getByRole('button', { name: 'Date, project, type' }).click();
  await page.getByRole('checkbox', { name: 'Add another after this' }).check();
  for (const title of ['Approve pricing', 'Review Haleon target', 'Chase the courier']) {
    await bar.fill(title);
    await bar.press('Enter');
    await expect(bar).toHaveValue('');
  }

  await page.goto('/inbox');
  await expect(page.getByText(/^3 to decide/)).toBeVisible();
  const options = page.getByRole('option');
  await expect(options).toHaveText([/Chase the courier/, /Review Haleon target/, /Approve pricing/]);

  await page.keyboard.press('t');
  await expect(page.getByText(/^2 to decide/)).toBeVisible();
  await expect(options.filter({ hasText: 'Chase the courier' })).toHaveCount(0);

  await page.keyboard.press('l');
  await expect(page.getByText(/^1 to decide/)).toBeVisible();

  await page.keyboard.press('x');
  await expect(page.getByText('Inbox zero.')).toBeVisible();

  await page.getByRole('tab', { name: 'Later' }).click();
  await expect(page.getByText('1 parked')).toBeVisible();
  await expect(page.getByRole('option')).toHaveText([/Review Haleon target/]);
});

test('serves the home-screen manifest', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.ok()).toBeTruthy();
  expect(await res.json()).toMatchObject({ start_url: '/capture', display: 'standalone' });
});

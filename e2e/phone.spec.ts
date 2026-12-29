import { test, expect } from '@playwright/test';

test('the page the home-screen icon opens is the Add box, with the bottom bar under it', async ({ page }) => {
  await page.goto('/capture');
  await expect(page.getByRole('heading', { level: 1, name: 'Add a task' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Task name' })).toBeFocused();
  await expect(page.getByRole('navigation', { name: 'Phone' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeHidden();
});

test('Today shows its navigation as a bottom bar on a phone', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Phone' });
  await expect(nav).toBeVisible();
  const box = await nav.boundingBox();
  const viewport = page.viewportSize();
  expect(box).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(box!.y + box!.height).toBeGreaterThan(viewport!.height - 2);
});

test('the bottom bar adds a task and reaches every other page', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Phone' });
  await nav.getByRole('button', { name: 'Add task' }).click();
  const add = page.getByRole('dialog');
  await add.getByRole('textbox', { name: 'Task name' }).fill('Ring the landlord');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Added to the Inbox: "Ring the landlord"')).toBeVisible();
  await expect(add).toHaveCount(0);
  await nav.getByRole('button', { name: 'More' }).click();
  await page.getByRole('dialog', { name: 'More' }).getByRole('link', { name: 'Shutdown' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Shutdown' })).toBeVisible();
});

test('no page scrolls sideways at 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  for (const path of ['/', '/inbox', '/tasks', '/projects', '/week', '/goals', '/canvas', '/notes', '/people', '/plan', '/focus', '/review', '/shutdown', '/settings', '/capture', '/dashboard']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
});

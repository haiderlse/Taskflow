import { test, expect, type Locator, type Page } from '@playwright/test';
import type { Canvas } from '../src/shared/exec/canvasSchemas';
import { API_PORT } from './ports';

// The canvas in a real browser. The other journeys never touch it, so it starts on the sample map.
const stored = async (page: Page): Promise<Canvas> => (await (await page.request.get(`http://127.0.0.1:${API_PORT}/api/canvas`)).json()).data;
const thought = (page: Page, text: string) => page.getByTestId('thought').filter({ hasText: text });
const segment = (page: Page, title: string) => page.getByTestId('segment').filter({ hasText: title });
const saved = (page: Page) => expect(page.getByRole('status').getByText('Saved', { exact: true })).toBeVisible();

async function open(page: Page) {
  await page.goto('/canvas');
  await expect(page.getByTestId('segment').first()).toBeVisible();
}

const middle = async (target: Locator) => {
  const box = await target.boundingBox();
  if (!box) throw new Error('not on the screen');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 6, from.y + 6);
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
}

test('a thought is dropped, grouped, linked and still there after a reload', async ({ page }, info) => {
  await open(page);
  await expect(page.getByTestId('thought')).toHaveCount(4);
  await expect(page.locator('.react-flow__edge-path')).toHaveCount(2);
  await page.screenshot({ path: info.outputPath('first-load.png') });

  // Quick Dump is ready to type into, and lands a card in the middle.
  await expect(page.getByRole('textbox', { name: 'Quick Dump' })).toBeFocused();
  await page.keyboard.type('Ask the bank about the limit');
  await page.keyboard.press('Enter');
  const card = thought(page, 'Ask the bank');
  await expect(card).toBeVisible();

  // Into a segment, and out again.
  const inside = await middle(segment(page, 'Open Questions'));
  await drag(page, await middle(card), inside);
  await saved(page);
  const questions = (await stored(page)).segments.find((other) => other.title === 'Open Questions');
  const of = async () => (await stored(page)).thoughts.find((other) => other.content.startsWith('Ask the bank'));
  expect((await of())?.segmentId).toBe(questions?.id);
  const area = await page.getByRole('region', { name: 'Thought canvas' }).boundingBox();
  await drag(page, await middle(card), { x: area!.x + area!.width / 2, y: area!.y + area!.height - 50 });
  await saved(page);
  expect((await of())?.segmentId).toBeNull();

  // An arrow from it to another card.
  await card.hover();
  await drag(page, await middle(card.locator('xpath=ancestor::*[contains(concat(" ",@class," ")," react-flow__node ")]').locator('.react-flow__handle-top.canvas-dot')), await middle(thought(page, 'worth acting on')));
  await expect(page.locator('.react-flow__edge-path')).toHaveCount(3);
  await saved(page);
  expect((await stored(page)).connections).toHaveLength(3);

  await page.reload();
  await expect(card).toBeVisible();
  await expect(page.locator('.react-flow__edge-path')).toHaveCount(3);
  await page.screenshot({ path: info.outputPath('after-use.png') });
});

test('a segment is added, named, moved with its cards and resized', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'New Segment' }).click();
  await expect(page.getByRole('textbox', { name: 'Segment title' })).toBeFocused();
  await page.keyboard.type('Next week');
  await page.keyboard.press('Enter');
  await expect(segment(page, 'Next week')).toBeVisible();
  await saved(page);

  // The view moved to the new segment: bring the whole map back before reaching for another one.
  await page.getByRole('button', { name: 'Fit View' }).click();
  await expect(segment(page, 'Core Idea').locator('.canvas-segment-bar')).toBeInViewport({ ratio: 0.9 });

  const before = await stored(page);
  const core = before.segments.find((other) => other.title === 'Core Idea')!;
  const mine = before.thoughts.filter((other) => other.segmentId === core.id);
  const bar = await middle(segment(page, 'Core Idea').locator('.canvas-segment-bar'));
  await drag(page, bar, { x: bar.x + 40, y: bar.y + 30 });
  await saved(page);
  const after = await stored(page);
  const now = after.segments.find((other) => other.id === core.id)!;
  expect(now.x).toBeGreaterThan(core.x);
  for (const was of mine) expect(after.thoughts.find((other) => other.id === was.id)!.x - was.x).toBeCloseTo(now.x - core.x, 3);

  const box = await segment(page, 'Core Idea').boundingBox();
  const corner = { x: box!.x + box!.width - 2, y: box!.y + box!.height - 2 };
  await drag(page, corner, { x: corner.x + 30, y: corner.y + 30 });
  await saved(page);
  expect((await stored(page)).segments.find((other) => other.id === core.id)!.width).toBeGreaterThan(core.width);
});

test('words typed a moment before the page is closed are kept', async ({ page, context }) => {
  await open(page);
  await thought(page, 'What am I assuming').dblclick();
  await page.getByRole('textbox', { name: 'Thought', exact: true }).fill('Typed just before closing');
  await page.close({ runBeforeUnload: true });
  const next = await context.newPage();
  await open(next);
  await expect(thought(next, 'Typed just before closing')).toBeVisible();
});

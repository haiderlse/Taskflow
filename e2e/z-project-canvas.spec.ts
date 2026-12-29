import { test, expect, type Locator, type Page } from '@playwright/test';
import type { OwnedCanvas } from '../src/shared/exec/canvasSchemas';
import { API_PORT } from './ports';

// Runs last on the desktop, and archives the projects it makes: the other journeys count projects and tasks.
const API = `http://127.0.0.1:${API_PORT}/api/exec`;
const made: string[] = [];

type Box = { x: number; y: number; width: number; height: number };
const send = async (page: Page, method: 'post' | 'patch', path: string, data: object) => {
  const answer = await page.request[method](API + path, { data });
  expect(answer.ok(), `${method} ${path}: ${await answer.text()}`).toBe(true);
  return (await answer.json()).data;
};
const stored = async (page: Page, id: string): Promise<OwnedCanvas> => (await (await page.request.get(`${API}/projects/${id}/canvas`)).json()).data;
const addProject = async (page: Page, project: object): Promise<string> => {
  const { id } = await send(page, 'post', '/projects', { context: 'work', ...project });
  made.push(id);
  return id;
};
const addTask = async (page: Page, projectId: string, title: string, patch: object = {}): Promise<string> => {
  const { task } = await send(page, 'post', '/capture', { title });
  await send(page, 'patch', `/tasks/${task.id}`, { projectId, status: 'later', ...patch });
  return task.id;
};
const boxes = async (all: Locator): Promise<Box[]> => {
  const found = await all.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));
  return found as Box[];
};
const overlap = (a: Box, b: Box) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
const saved = (page: Page) => expect(page.getByRole('status').getByText('Saved', { exact: true })).toBeVisible();
const thought = (page: Page, text: string) => page.getByTestId('thought').filter({ hasText: text });
const places = (canvas: OwnedCanvas) => [...canvas.segments, ...canvas.thoughts].map((thing) => [thing.id, thing.x, thing.y]);

test.afterAll(async ({ request }) => {
  for (const id of made) {
    const { tasks } = (await (await request.get(`${API}/projects/${id}`)).json()).data as { tasks: { id: string }[] };
    for (const task of tasks) await request.patch(`${API}/tasks/${task.id}`, { data: { status: 'killed' } });
    await request.patch(`${API}/projects/${id}`, { data: { status: 'archived' } });
  }
  await request.patch(`${API}/areas/job`, { data: { name: '' } });
});

test('a project has a canvas drawn from what it holds, and it stays as it was left', async ({ page }, info) => {
  const long = 'Quarter-end orders are still to be decided, and the reviewed file is with the manager. No confirmation seen.';
  const id = await addProject(page, {
    name: 'Open the shop',
    goal: 'A profitable shop selling through the store, the website and the app',
    nextMove: 'Have the shelf checked',
    rag: 'red',
    notes: `## Where it stands, 28 Dec 2026\nRED: two checks have no record.\n\nDone\n- The till works again.\n- ${long}\n\nOpen\n- Item costs. Waits on you.\n- ${long.replace('orders', 'costs')}\n  - First supplier: 25\n  - Second supplier: 5\n\nNothing else is checked.\n\n## Background\nPrivate.`,
  });
  await send(page, 'post', `/projects/${id}/milestones`, { title: 'Paperwork' });
  await send(page, 'post', `/projects/${id}/milestones`, { title: 'Open the doors' });
  const first = await addTask(page, id, 'Get a UPS for the shop PC, the router and the receipt printer', { dueDate: '2020-01-01' });
  const second = await addTask(page, id, 'Move the till');
  for (let count = 1; count <= 8; count += 1) await addTask(page, id, `${'A longer task title to fill more lines '.repeat(count % 4)}number ${count}`);
  await send(page, 'post', `/tasks/${second}/dependencies`, { blockedBy: first });

  // From the page of all canvases to this one.
  await page.goto('/canvas/projects');
  await expect(page.getByRole('link', { name: /Open the shop/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('all-canvases.png') });
  await page.getByRole('link', { name: /Open the shop/ }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${id}/canvas$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Open the shop' })).toBeVisible();
  await expect(page.getByTestId('segment').first()).toBeVisible();
  await expect(thought(page, 'Get a UPS')).toContainText('Late, was due Wed 1 Jan 2020');
  // Next move to goal, one step to the next, a task to the one that waits on it.
  await expect(page.locator('.react-flow__edge-path')).toHaveCount(3);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('drawn.png') });

  // As really drawn, with real letters: every card inside a segment, below its title, and nothing over anything else.
  const cards = await boxes(page.getByTestId('thought'));
  const segments = await boxes(page.getByTestId('segment'));
  const bars = await boxes(page.locator('.canvas-segment-bar'));
  expect(cards).toHaveLength(3 + 2 + 5 + 10);
  cards.forEach((card, index) => {
    expect(segments.filter((other) => card.x >= other.x && card.y >= other.y && card.x + card.width <= other.x + other.width && card.y + card.height <= other.y + other.height)).toHaveLength(1);
    expect([...cards.slice(index + 1), ...bars].some((other) => overlap(card, other))).toBe(false);
  });
  segments.forEach((segment, index) => expect(segments.slice(index + 1).some((other) => overlap(segment, other))).toBe(false));

  // Change it, and it is not drawn again.
  const before = await stored(page, id);
  await thought(page, 'A profitable shop').dblclick();
  await page.getByRole('textbox', { name: 'Thought', exact: true }).fill('Break even first');
  await page.keyboard.press('Escape');
  await saved(page);
  await page.reload();
  await expect(thought(page, 'Break even first')).toBeVisible();
  await expect(thought(page, 'A profitable shop')).toHaveCount(0);
  expect(places(await stored(page, id))).toEqual(places(before));

  // What the project gains is offered, and added beside the rest.
  await addTask(page, id, 'Hire a guard');
  await page.reload();
  await page.getByRole('button', { name: 'Add 1 new card' }).click();
  // On the screen, not only on the canvas.
  await expect(thought(page, 'Hire a guard')).toBeInViewport({ ratio: 0.9 });
  expect(places(await stored(page, id)).filter(([key]) => places(before).some(([other]) => other === key))).toEqual(places(before));
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('with-news.png') });
});

test('a new segment never puts its title under a loose card, and moves nothing', async ({ page }, info) => {
  const id = await addProject(page, { name: 'Title check' });
  await stored(page, id); // Asking for it is what makes it.
  // The middle of these two puts the top of a new segment right across the upper one.
  await send(page, 'post', '/thoughts', { canvasId: id, content: 'Upper card', x: 0, y: 0 });
  await send(page, 'post', '/thoughts', { canvasId: id, content: 'Lower card', x: 0, y: 260 });
  const before = await stored(page, id);
  await page.goto(`/projects/${id}/canvas`);
  await expect(page.getByTestId('thought')).toHaveCount(2);
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'New Segment' }).click();
  const title = page.getByRole('textbox', { name: 'Segment title' });
  await expect(title).toBeFocused();
  await expect(title).toBeInViewport();
  await page.keyboard.type('Next week');
  await page.keyboard.press('Enter');
  await saved(page);
  await page.waitForTimeout(400);
  const [bar] = await boxes(page.locator('.canvas-segment-bar'));
  for (const card of await boxes(page.getByTestId('thought'))) expect(overlap(bar, card)).toBe(false);
  await page.screenshot({ path: info.outputPath('title-clear.png') });
  const after = await stored(page, id);
  expect(after.segments.map((segment) => segment.title)).toEqual(['Next week']);
  expect(after.thoughts.map(({ id: key, x, y }) => [key, x, y])).toEqual(before.thoughts.map(({ id: key, x, y }) => [key, x, y]));
  expect(after.thoughts.map((card) => card.segmentId)).toContain(after.segments[0].id);
});

test('an area shows its projects side by side, and each opens its own canvas', async ({ page }, info) => {
  const ids: string[] = [];
  for (let count = 1; count <= 12; count += 1) {
    ids.push(await addProject(page, { name: `Work project ${count}`, area: 'job', rag: ['red', 'amber', 'green'][count % 3], nextMove: 'Send the list to the supplier and ask for an answer. '.repeat(1 + (count % 3)).trim(), notes: `## Where it stands, 28 Dec 2026\n${'Something is late and one answer is missing. '.repeat(1 + (count % 4)).trim()}` }));
  }
  await send(page, 'patch', '/areas/job', { name: 'The company' });
  await page.goto('/canvas/projects');
  const group = page.getByRole('region', { name: 'The company' });
  await expect(group.getByRole('link')).toHaveCount(13);
  await group.getByRole('link', { name: /all projects/ }).click();
  await expect(page).toHaveURL(/\/canvas\/areas\/job$/);
  await expect(page.getByTestId('segment')).toHaveCount(12);
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('area.png') });
  const cards = await boxes(page.getByTestId('thought'));
  const segments = await boxes(page.getByTestId('segment'));
  cards.forEach((card, index) => {
    expect(segments.filter((other) => card.x >= other.x && card.y >= other.y && card.x + card.width <= other.x + other.width && card.y + card.height <= other.y + other.height)).toHaveLength(1);
    expect(cards.slice(index + 1).some((other) => overlap(card, other))).toBe(false);
  });
  await page.getByRole('link', { name: 'Open its canvas' }).first().click();
  await expect(page).toHaveURL(/\/projects\/[^/]+\/canvas$/);
  await page.getByRole('link', { name: 'The company' }).click();
  await expect(page.getByTestId('segment')).toHaveCount(12);

  // The same name wherever the group is shown.
  await page.goto('/projects');
  await expect(page.getByRole('article', { name: 'Work project 12' })).toContainText('The company');
  await expect(page.getByRole('option', { name: 'The company (12)' })).toBeAttached();
  await page.screenshot({ path: info.outputPath('portfolio-named.png') });
});

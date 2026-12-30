import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../test/render';
import { stubFetch, json } from '../test/fetch';
import { SETTINGS, makeTask } from '../test/fixtures';

afterEach(() => vi.unstubAllGlobals());

describe('/capture', () => {
  it('is the Add box, ready to type into, with the last five below it, inside the menu', async () => {
    const tasks = [6, 5, 4, 3, 2, 1].map((n) => makeTask({ title: `Item ${n}` }));
    stubFetch((url) => (url.endsWith('/settings') ? json(SETTINGS) : json(tasks)));
    renderRoute('/capture');
    expect(await screen.findByText(/6 in the Inbox/)).toBeInTheDocument();
    const recent = screen.getByRole('list', { name: 'Last added' });
    expect(within(recent).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Item 6', 'Item 5', 'Item 4', 'Item 3', 'Item 2']);
    expect(screen.getByRole('textbox', { name: 'Task name' })).toHaveFocus();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });

  it('stays open after a task is added, says where it went, and is ready for the next', async () => {
    stubFetch((url, init) => (url.endsWith('/settings') ? json(SETTINGS) : init?.method === 'POST' ? json({ task: makeTask({ title: 'Call the supplier' }), sources: [], duplicate: false }, 201) : json([])));
    renderRoute('/capture');
    const box = await screen.findByRole('textbox', { name: 'Task name' });
    await userEvent.type(box, 'Call the supplier{enter}');
    expect(await screen.findByText('Added to the Inbox: "Call the supplier"')).toBeInTheDocument();
    expect(box).toHaveValue('');
    expect(box).toHaveFocus();
  });
});

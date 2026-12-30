import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderRoute } from '../../test/render';
import { stubFetch, json, failure } from '../../test/fetch';
import { SETTINGS, makeProjectSummary, makeTask } from '../../test/fixtures';
import type { TaskPatch } from '../../shared/exec/schemas';

afterEach(() => vi.unstubAllGlobals());

const eluvo = makeProjectSummary({ name: 'Eluvo' });
const healify = makeProjectSummary({ name: 'Healify' });
const old = makeProjectSummary({ name: 'Old one', status: 'archived' });

async function openPanel({ refuse = false } = {}) {
  let task = makeTask({ title: 'Approve the logo', status: 'later', projectId: eluvo.id, notes: 'Plum version.\nasana:12345', type: 'decision', tags: ['logo'] });
  const calls = stubFetch((url, init) => {
    const path = new URL(url, 'http://local').pathname;
    if (path.endsWith('/settings')) return json(SETTINGS);
    if (path.endsWith('/projects')) return json([eluvo, healify, old]);
    if (init?.method === 'PATCH') {
      if (refuse) return failure(500, 'INTERNAL', 'internal server error');
      task = { ...task, ...(JSON.parse(String(init.body)) as TaskPatch) } as typeof task;
      return json(task);
    }
    if (path.endsWith(`/tasks/${task.id}`)) return json({ task, sources: [], blockedBy: [], blocks: [] });
    return json(path.endsWith('/tasks') ? [task] : []);
  });
  renderRoute('/tasks');
  await userEvent.click(await screen.findByRole('button', { name: /Approve the logo/ }));
  const panel = await screen.findByRole('dialog', { name: 'Approve the logo' });
  return { panel: within(panel), patches: () => calls.filter((call) => call.method === 'PATCH').map((call) => call.body) };
}

describe('the task panel', () => {
  it('saves a new title by itself and says so', async () => {
    const { panel, patches } = await openPanel();
    const title = panel.getByRole('textbox', { name: 'Title' });
    expect(panel.getByText('Decision')).toBeInTheDocument();
    expect(panel.getByText('#logo')).toBeInTheDocument();
    fireEvent.change(title, { target: { value: 'Approve the new logo' } });
    expect(patches()).toEqual([]);
    await waitFor(() => expect(patches()).toEqual([{ title: 'Approve the new logo' }]), { timeout: 3000 });
    expect(await panel.findByText('Saved')).toBeInTheDocument();
    expect(title).toHaveValue('Approve the new logo');
  });

  it('never saves an empty title: leaving it brings the old one back', async () => {
    const { panel, patches } = await openPanel();
    const title = panel.getByRole('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: '  ' } });
    expect(panel.getByText('A task needs a title.')).toBeInTheDocument();
    fireEvent.blur(title);
    expect(title).toHaveValue('Approve the logo');
    expect(patches()).toEqual([]);
  });

  it('saves the notes when they are left, and keeps the mark of the import out of sight and in place', async () => {
    const { panel, patches } = await openPanel();
    const notes = panel.getByRole('textbox', { name: 'Notes' });
    expect(notes).toHaveValue('Plum version.');
    fireEvent.change(notes, { target: { value: 'Plum version, no gold.' } });
    fireEvent.blur(notes);
    await waitFor(() => expect(patches()).toEqual([{ notes: 'Plum version, no gold.\nasana:12345' }]));
  });

  it('saves what was typed when it is closed straight away', async () => {
    const { panel, patches } = await openPanel();
    fireEvent.change(panel.getByRole('textbox', { name: 'Notes' }), { target: { value: 'Gold.' } });
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(patches()).toEqual([{ notes: 'Gold.\nasana:12345' }]));
  });

  it('moves the task to another project, or to none; archived ones are not offered', async () => {
    const { panel, patches } = await openPanel();
    const project = panel.getByRole('combobox', { name: 'Project' });
    expect(within(project).getAllByRole('option').map((option) => option.textContent)).toEqual(['No project', 'Eluvo', 'Healify']);
    await userEvent.selectOptions(project, 'Healify');
    await waitFor(() => expect(patches()).toEqual([{ projectId: healify.id }]));
    await waitFor(() => expect(project).toHaveValue(healify.id));
    await userEvent.selectOptions(project, 'No project');
    await waitFor(() => expect(patches().at(-1)).toEqual({ projectId: null }));
  });

  it('says when a change was not saved, and keeps what was typed', async () => {
    const { panel } = await openPanel({ refuse: true });
    const title = panel.getByRole('textbox', { name: 'Title' });
    fireEvent.change(title, { target: { value: 'Approve it' } });
    fireEvent.blur(title);
    expect(await panel.findByText('Not saved')).toBeInTheDocument();
    expect(title).toHaveValue('Approve it');
  });
});

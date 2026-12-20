import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiKeys } from './ApiKeys';
import { renderWithProviders } from '../../test/render';
import { stubFetch, json, failure } from '../../test/fetch';
import type { ApiKey } from '../../shared/exec/accessSchemas';

afterEach(() => vi.unstubAllGlobals());

const ZONE = 'Asia/Karachi';
const hermes: ApiKey = {
  id: 'a0000000-0000-4000-8000-000000000001',
  name: 'hermes',
  actor: 'app:hermes',
  scopes: ['propose'],
  createdAt: '2026-12-13T05:00:00.000Z',
  lastUsedAt: '2026-12-13T05:32:00.000Z',
  revokedAt: null,
};
const phone: ApiKey = { ...hermes, id: 'a0000000-0000-4000-8000-000000000002', name: 'phone', actor: 'app:phone', scopes: ['read'], lastUsedAt: null };
const old: ApiKey = { ...hermes, id: 'a0000000-0000-4000-8000-000000000003', name: 'clarus', actor: 'app:clarus', scopes: ['read', 'write'], revokedAt: '2026-12-13T06:00:00.000Z' };
const SECRET = 'tf_abcDEF123';

const writes = (calls: ReturnType<typeof stubFetch>) => calls.filter((call) => call.method !== 'GET');

describe('ApiKeys', () => {
  it('lists the keys with scope, last use and revocation; a revoked one has no Revoke', async () => {
    stubFetch(() => json([hermes, phone, old]));
    renderWithProviders(<ApiKeys timeZone={ZONE} />);
    const rows = await within(await screen.findByRole('list', { name: 'Keys' })).findAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('hermes · app:hermes · propose');
    expect(rows[0]).toHaveTextContent('created Sun 13 Dec 10:00 · last used Sun 13 Dec 10:32');
    expect(rows[1]).toHaveTextContent('phone · app:phone · read');
    expect(rows[1]).toHaveTextContent('last used never');
    expect(rows[2]).toHaveTextContent('clarus · app:clarus · write');
    expect(rows[2]).toHaveTextContent('revoked Sun 13 Dec 11:00');
    expect(within(rows[2]).queryByRole('button')).toBeNull();
    expect(within(rows[0]).getByRole('button', { name: 'Revoke hermes' })).toBeInTheDocument();
  });

  it('creates a key, shows it once with a copy button, then puts it away', async () => {
    const calls = stubFetch((_url, init) => (init?.method === 'POST' ? json({ ...hermes, lastUsedAt: null, key: SECRET }, 201) : json([])));
    const writeText = vi.fn(async () => undefined);
    renderWithProviders(<ApiKeys timeZone={ZONE} />);
    // After render: user-event installs its own clipboard stub when it is set up, so ours goes on top of it.
    const user = userEvent.setup();
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    expect(await screen.findByText('No keys yet.')).toBeInTheDocument();
    expect(screen.getByText(/Propose: can add tasks and updates/)).toBeInTheDocument();
    const form = screen.getByRole('form', { name: 'New API key' });
    const create = within(form).getByRole('button', { name: 'Create key' });
    expect(create).toBeDisabled();
    expect(within(form).getByLabelText('Scope')).toHaveValue('propose');
    await user.type(within(form).getByLabelText('App name'), 'Hermes');
    expect(within(form).getByRole('alert')).toHaveTextContent('Lowercase letters');
    expect(create).toBeDisabled();
    await user.clear(within(form).getByLabelText('App name'));
    await user.type(within(form).getByLabelText('App name'), 'hermes');
    await user.click(create);
    await waitFor(() => expect(writes(calls)).toEqual([{ url: '/api/exec/keys', method: 'POST', body: { name: 'hermes', scopes: ['propose'] } }]));

    const shown = await screen.findByRole('group', { name: 'New key for hermes' });
    expect(within(shown).getByLabelText('Key for hermes')).toHaveValue(SECRET);
    expect(within(shown).getByLabelText('Key for hermes')).toHaveAttribute('readonly');
    expect(shown).toHaveTextContent('It will not be shown again');
    expect(within(form).getByLabelText('App name')).toHaveValue('');
    await user.click(within(shown).getByRole('button', { name: 'Copy key' }));
    expect(writeText).toHaveBeenCalledWith(SECRET);
    expect(await screen.findByText('Key copied.')).toBeInTheDocument();
    await user.click(within(shown).getByRole('button', { name: 'I have copied it' }));
    expect(screen.queryByDisplayValue(SECRET)).toBeNull();
  });

  it('creates with another scope, and says why a key could not be created or copied', async () => {
    const calls = stubFetch((_url, init) => (init?.method === 'POST' ? failure(409, 'CONFLICT', 'a key with that name is in use; revoke it first or pick another name') : json([hermes])));
    renderWithProviders(<ApiKeys timeZone={ZONE} />);
    const user = userEvent.setup();
    await screen.findByRole('list', { name: 'Keys' });
    await user.type(screen.getByLabelText('App name'), 'import:asana');
    await user.selectOptions(screen.getByLabelText('Scope'), 'write');
    await user.click(screen.getByRole('button', { name: 'Create key' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Could not create the key: a key with that name is in use');
    expect(writes(calls)[0].body).toEqual({ name: 'import:asana', scopes: ['write'] });
    expect(screen.getByLabelText('App name')).toHaveValue('import:asana');
  });

  it('falls back to copying by hand when the clipboard is not available', async () => {
    stubFetch((_url, init) => (init?.method === 'POST' ? json({ ...hermes, key: SECRET }, 201) : json([])));
    renderWithProviders(<ApiKeys timeZone={ZONE} />);
    const user = userEvent.setup();
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    await user.type(await screen.findByLabelText('App name'), 'hermes');
    await user.click(screen.getByRole('button', { name: 'Create key' }));
    await user.click(await screen.findByRole('button', { name: 'Copy key' }));
    expect(await screen.findByText('Could not copy; select the key and copy it by hand.')).toBeInTheDocument();
  });

  it('revokes a key only after a second step', async () => {
    const calls = stubFetch((_url, init) => (init?.method === 'DELETE' ? json({ ...hermes, revokedAt: '2026-12-13T07:00:00.000Z' }) : json([hermes])));
    renderWithProviders(<ApiKeys timeZone={ZONE} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke hermes' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Revoke hermes?' });
    expect(dialog).toHaveTextContent('The app stops working at once.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(writes(calls)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Revoke hermes' }));
    await userEvent.click(screen.getByRole('button', { name: 'Revoke key' }));
    await waitFor(() => expect(writes(calls)).toEqual([{ url: `/api/exec/keys/${hermes.id}`, method: 'DELETE', body: undefined }]));
    expect(await screen.findByText('Key revoked.')).toBeInTheDocument();
  });

  it('offers a retry when the keys cannot be read', async () => {
    stubFetch(() => failure(403, 'FORBIDDEN', 'only Ali can do this; an API key cannot'));
    renderWithProviders(<ApiKeys timeZone={ZONE} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the API keys: only Ali can do this');
  });
});

describe('Connect an assistant', () => {
  const route = (openUntil: string | null) => (url: string, init?: RequestInit) =>
    url.endsWith('/keys/sign-in') ? json({ openUntil: init?.method === 'POST' ? '2026-12-13T05:10:00.000Z' : openUntil }) : json([]);

  it('opens sign-in for ten minutes and says until when', async () => {
    const calls = stubFetch(route(null));
    renderWithProviders(<ApiKeys timeZone={ZONE} />);
    const group = await screen.findByRole('group', { name: 'Connect an assistant' });
    await userEvent.setup().click(await within(group).findByRole('button', { name: 'Open sign-in for 10 minutes' }));
    expect(await within(group).findByRole('status')).toHaveTextContent('Sign-in is open until Sun 13 Dec 10:10. It shuts after one approval.');
    expect(writes(calls).map((call) => [call.method, call.url.replace(/^.*\/api\/exec/, '')])).toEqual([['POST', '/keys/sign-in']]);
    expect(within(group).queryByRole('button')).toBeNull();
  });

  it('shows that sign-in is already open', async () => {
    stubFetch(route('2026-12-13T05:10:00.000Z'));
    renderWithProviders(<ApiKeys timeZone={ZONE} />);
    expect(await screen.findByRole('status')).toHaveTextContent('Sign-in is open until Sun 13 Dec 10:10');
  });
});

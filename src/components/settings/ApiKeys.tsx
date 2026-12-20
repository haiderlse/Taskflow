import { useState, type FormEvent } from 'react';
import { LoadError } from '../LoadError';
import { useToast } from '../Toast';
import { PRIMARY, QUIET, SECONDARY, SMALL_FIELD } from '../ui';
import { useApiKeys, useCreateApiKey, useOpenSignIn, useRevokeApiKey, useSignInWindow } from '../../api/access';
import { useReportError } from '../../api/errors';
import { formatStamp } from '../../lib/recordText';
import { SCOPES, widestScope, type ApiKey, type CreatedApiKey, type Scope } from '../../shared/exec/accessSchemas';

const SCOPE_NOTES: Record<Scope, string> = {
  read: 'Read: can look, cannot change anything.',
  propose: 'Propose: can add tasks and updates and file what it just added; closing, deletions and changes to anything else wait for your yes.',
  write: 'Write: can change anything you can, without asking.',
};
const NAME_PATTERN = /^[a-z0-9][a-z0-9:_-]{0,39}$/;

function NewKey({ created, onDone }: { created: CreatedApiKey; onDone: () => void }) {
  const toast = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(created.key);
      toast.show('Key copied.');
    } catch {
      toast.show('Could not copy; select the key and copy it by hand.');
    }
  };
  return (
    <div role="group" aria-label={`New key for ${created.name}`} className="space-y-2 rounded-lg border border-line p-3 dark:border-ink-muted">
      <label className="block text-sm">
        <span className="block">Key for {created.name}</span>
        <input readOnly value={created.key} onFocus={(e) => e.target.select()} className={`${SMALL_FIELD} w-full font-mono`} />
      </label>
      <p className="text-sm">Copy it now. It will not be shown again; only you and the app should have it.</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => void copy()} className={SECONDARY}>Copy key</button>
        <button type="button" onClick={onDone} className={QUIET}>I have copied it</button>
      </div>
    </div>
  );
}

function KeyRow({ apiKey, timeZone }: { apiKey: ApiKey; timeZone: string }) {
  const revoke = useRevokeApiKey();
  const report = useReportError();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const revoked = apiKey.revokedAt !== null;
  return (
    <li className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm ${revoked ? 'text-ink-muted' : ''}`}>
      <p className="min-w-0 flex-1">
        <span className="font-medium">{apiKey.name}</span> · {apiKey.actor} · {widestScope(apiKey.scopes)}
        <span className="block text-ink-muted">
          created {formatStamp(apiKey.createdAt, timeZone)} · last used {apiKey.lastUsedAt ? formatStamp(apiKey.lastUsedAt, timeZone) : 'never'}
          {apiKey.revokedAt && ` · revoked ${formatStamp(apiKey.revokedAt, timeZone)}`}
        </span>
      </p>
      {!revoked && !confirming && (
        <button type="button" aria-label={`Revoke ${apiKey.name}`} onClick={() => setConfirming(true)} className={QUIET}>Revoke</button>
      )}
      {!revoked && confirming && (
        <div role="alertdialog" aria-label={`Revoke ${apiKey.name}?`} className="flex flex-wrap items-center gap-2">
          <span>The app stops working at once.</span>
          <button
            type="button"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate(apiKey.id, { onSuccess: () => toast.show('Key revoked.'), onError: report('revoke the key') })}
            className="rounded bg-red-700 px-3 py-1.5 text-sm text-white disabled:opacity-40"
          >
            Revoke key
          </button>
          <button type="button" onClick={() => setConfirming(false)} className={QUIET}>Keep it</button>
        </div>
      )}
    </li>
  );
}

/**
 * A hosted assistant (claude.ai, ChatGPT) signs in instead of taking a key. Its
 * request can be approved only while this is open, so a link someone else
 * sends cannot be approved by a stray click.
 */
function ConnectAssistant({ timeZone }: { timeZone: string }) {
  const signIn = useSignInWindow();
  const open = useOpenSignIn();
  const report = useReportError();
  const openUntil = signIn.data?.openUntil ?? null;
  return (
    <div role="group" aria-label="Connect an assistant" className="space-y-2 rounded-lg border border-line p-3 text-sm dark:border-ink-muted">
      <p className="font-medium">Connect an assistant that signs in</p>
      <p className="text-ink-muted">
        For claude.ai or ChatGPT: open sign-in here, then add the connector in the assistant and approve it on the page it sends you to. It gets its own entry below, with the propose scope.
      </p>
      {openUntil ? (
        <p role="status">Sign-in is open until {formatStamp(openUntil, timeZone)}. It shuts after one approval.</p>
      ) : (
        <button type="button" disabled={open.isPending} onClick={() => open.mutate(undefined, { onError: report('open sign-in') })} className={SECONDARY}>
          Open sign-in for 10 minutes
        </button>
      )}
    </div>
  );
}

/** Settings → API keys: hand a key to another app, see when each was last used, take one back. */
export function ApiKeys({ timeZone }: { timeZone: string }) {
  const keys = useApiKeys();
  const create = useCreateApiKey();
  const report = useReportError();
  const [name, setName] = useState('');
  const [scope, setScope] = useState<Scope>('propose');
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const valid = NAME_PATTERN.test(name.trim());
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || create.isPending) return;
    create.mutate(
      { name: name.trim(), scopes: [scope] },
      {
        onSuccess: (key) => {
          setCreated(key);
          setName('');
        },
        onError: report('create the key'),
      }
    );
  };
  return (
    <section aria-label="API keys" className="space-y-4">
      <h2 className="text-xl font-medium">API keys</h2>
      <p className="text-sm text-ink-muted">A key lets another app (Hermes, Clarus, the phone) read and change this record under its own name.</p>
      <form aria-label="New API key" onSubmit={submit} className="space-y-2">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="block">App name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="hermes" maxLength={40} autoCapitalize="none" className={SMALL_FIELD} />
          </label>
          <label className="text-sm">
            <span className="block">Scope</span>
            <select value={scope} onChange={(e) => setScope(e.target.value as Scope)} className={SMALL_FIELD}>
              {SCOPES.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <button type="submit" disabled={!valid || create.isPending} className={PRIMARY}>Create key</button>
        </div>
        {name.trim() !== '' && !valid && <p role="alert" className="text-sm">Lowercase letters, digits, - _ and : only, starting with a letter or digit.</p>}
        <ul className="text-sm text-ink-muted">
          {SCOPES.map((option) => <li key={option}>{SCOPE_NOTES[option]}</li>)}
        </ul>
      </form>
      <ConnectAssistant timeZone={timeZone} />
      {created && <NewKey created={created} onDone={() => setCreated(null)} />}
      {keys.isError && <LoadError what="the API keys" error={keys.error} onRetry={() => void keys.refetch()} />}
      {keys.isSuccess && keys.data.length === 0 && <p className="text-sm text-ink-muted">No keys yet.</p>}
      {keys.isSuccess && keys.data.length > 0 && (
        <ul aria-label="Keys" className="divide-y divide-line dark:divide-ink-muted">
          {keys.data.map((apiKey) => <KeyRow key={apiKey.id} apiKey={apiKey} timeZone={timeZone} />)}
        </ul>
      )}
    </section>
  );
}

import type { Proposed } from '../../src/shared/exec/accessSchemas';

export const DEFAULT_API_URL = 'http://127.0.0.1:4100/api/exec';

export type ApiOptions = { baseUrl: string; apiKey: string; fetch?: typeof fetch };

/** What a call came back with, already sorted into the three things a tool can say. */
export type ApiResult =
  | { kind: 'ok'; data: unknown }
  | { kind: 'proposed'; proposal: Proposed }
  | { kind: 'error'; status: number; code: string; message: string; details?: unknown };

export type Api = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown) => Promise<ApiResult>;

/** Reads the connector's settings from the environment. The key is required: without one, a call from this machine would count as Ali himself. */
export function apiOptionsFrom(env: Record<string, string | undefined>): ApiOptions {
  const apiKey = env.TASKFLOW_API_KEY?.trim();
  if (!apiKey) throw new Error('TASKFLOW_API_KEY is not set. Create a key in Taskflow under Settings → API keys and put it in this server\'s environment.');
  const baseUrl = (env.TASKFLOW_API_URL?.trim() || DEFAULT_API_URL).replace(/\/+$/, '');
  if (!/^https?:\/\//.test(baseUrl)) throw new Error('TASKFLOW_API_URL must start with http:// or https://');
  return { baseUrl, apiKey };
}

/** One function that calls the Taskflow HTTP API with the app's key, so every rule of the API applies to the connector too. */
export function createApi(options: ApiOptions): Api {
  const send = options.fetch ?? fetch;
  return async (method, path, body) => {
    let res: Response;
    try {
      res = await send(`${options.baseUrl}${path}`, {
        method,
        // The import's dry run may read without a key, from this machine; everything else carries one.
        headers: { ...(options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        // The API never redirects. Following one could carry the key somewhere it was not meant to go.
        redirect: 'error',
      });
    } catch {
      return { kind: 'error', status: 0, code: 'NETWORK', message: `Taskflow is not reachable at ${options.baseUrl}` };
    }
    const text = await res.text();
    if (res.ok && !(res.headers.get('content-type') ?? '').includes('json')) return { kind: 'ok', data: text };
    let envelope: { success?: boolean; data?: unknown; error?: string; code?: string; details?: unknown };
    try {
      envelope = JSON.parse(text) as typeof envelope;
    } catch {
      return { kind: 'error', status: res.status, code: 'INTERNAL', message: 'Taskflow answered with something unreadable' };
    }
    if (envelope.success !== true) {
      return { kind: 'error', status: res.status, code: envelope.code ?? 'INTERNAL', message: envelope.error ?? 'the request failed', details: envelope.details };
    }
    if (res.status === 202) return { kind: 'proposed', proposal: envelope.data as Proposed };
    return { kind: 'ok', data: envelope.data };
  };
}

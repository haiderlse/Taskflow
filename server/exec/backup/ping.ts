export type PingSignal = 'start' | 'success' | 'fail';

const SUFFIX: Record<PingSignal, string> = { start: '/start', success: '', fail: '/fail' };

/**
 * Tells healthchecks how the backup is going. It never throws and never waits
 * long: monitoring being down must not stop, or fail, the backup itself.
 */
export async function ping(
  url: string | undefined,
  signal: PingSignal,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 5000
): Promise<void> {
  if (!url) return;
  try {
    await fetchFn(url.replace(/\/+$/, '') + SUFFIX[signal], { signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    // Unreachable or slow: healthchecks will notice the missing ping on its own schedule.
  }
}

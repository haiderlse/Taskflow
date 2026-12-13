export const RATE_LIMIT = 300;
export const RATE_WINDOW_MS = 60_000;

export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };
export type RateLimiter = (id: string) => RateDecision;

/**
 * A sliding window per key, held in memory: at most `limit` requests in any
 * `windowMs`. A restart forgets the counts, which only ever errs towards letting
 * a request through.
 */
export function createRateLimiter(now: () => number = Date.now, limit = RATE_LIMIT, windowMs = RATE_WINDOW_MS): RateLimiter {
  const seen = new Map<string, number[]>();
  return (id) => {
    const at = now();
    const recent = (seen.get(id) ?? []).filter((time) => at - time < windowMs);
    if (recent.length >= limit) {
      seen.set(id, recent);
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + windowMs - at) / 1000)) };
    }
    seen.set(id, [...recent, at]);
    return { allowed: true };
  };
}

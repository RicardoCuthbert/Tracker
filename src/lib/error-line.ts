// A5 step 0 (docs/OPERATIONS.md §7): one allowlisted JSON line per server error.
// Each field must match its own pattern or becomes null, so messages, stacks, paths, headers,
// args, IDs, amounts, notes and emails can never reach the log.
type Meta = { route?: unknown; routeType?: unknown; method?: unknown; operation?: unknown };
const pick = (value: unknown, pattern: RegExp) => (typeof value === 'string' && pattern.test(value) ? value : null);

export function logError(event: 'server_error' | 'save_failed', error: unknown, meta: Meta): string {
  // Hostile getters or proxies on a thrown value must not break the request.
  const read = (key: string) => { try { return (error as Record<string, unknown>)[key]; } catch { return undefined; } };
  const e = typeof error === 'object' && error !== null ? read : () => undefined;
  const sqlstate = pick(e('code'), /^[0-9A-Z]{5}$/);
  const release = pick(process.env.VERCEL_GIT_COMMIT_SHA, /^[0-9a-f]{7,40}$/);
  const line = JSON.stringify(event === 'save_failed'
    ? { event, operation: pick(meta.operation, /^[a-z_]{1,64}$/), sqlstate, release }
    : { event, route: pick(meta.route, /^\/[A-Za-z0-9_\-/[\]().@]{0,200}$/), routeType: pick(meta.routeType, /^(render|route|action|proxy)$/),
      method: pick(meta.method, /^[A-Z]{3,7}$/), digest: pick(e('digest'), /^[0-9A-Za-z_-]{1,64}$/),
      errorName: pick(e('name'), /^[A-Za-z][A-Za-z0-9]{0,63}$/), sqlstate, release });
  try { console.error(line); } catch { /* a logging failure must not break the request */ }
  return line;
}

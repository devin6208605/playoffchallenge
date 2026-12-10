import { ProviderError } from "./types";

/**
 * Server-side JSON fetch with timeout, retries with exponential backoff, and a small
 * in-process rate limiter + response cache so bursts of sync work stay polite.
 */
const MIN_INTERVAL_MS = Number(process.env.PROVIDER_MIN_INTERVAL_MS ?? 150);
const CACHE_TTL_MS = Number(process.env.PROVIDER_CACHE_TTL_MS ?? 20_000);
let lastRequest = 0;
const cache = new Map<string, { at: number; body: unknown }>();

export async function fetchJson<T>(url: string, opts: { retries?: number; timeoutMs?: number; cacheMs?: number } = {}): Promise<T> {
  const { retries = 3, timeoutMs = 10_000, cacheMs = CACHE_TTL_MS } = opts;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < cacheMs) return hit.body as T;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const wait = lastRequest + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequest = Date.now();
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: "application/json", "user-agent": "playoff-challenge/1.0" },
        cache: "no-store",
      });
      if (res.status === 404) throw new ProviderError(`Not found: ${url}`, false);
      if (res.status === 429 || res.status >= 500) throw new ProviderError(`HTTP ${res.status} from ${url}`);
      if (!res.ok) throw new ProviderError(`HTTP ${res.status} from ${url}`, false);
      const body = (await res.json()) as T;
      cache.set(url, { at: Date.now(), body });
      if (cache.size > 500) cache.delete(cache.keys().next().value!);
      return body;
    } catch (e) {
      lastErr = e;
      if (e instanceof ProviderError && !e.retriable) throw e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
  throw lastErr instanceof Error ? new ProviderError(lastErr.message) : new ProviderError(String(lastErr));
}

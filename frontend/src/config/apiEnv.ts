/**
 * Browser API base URL (Vite `import.meta.env`).
 *
 * - **Empty (default):** requests use same-origin paths like `/api/v1/...` and `/health` — works with
 *   the Vite dev proxy or when the UI is served behind the same host as the API.
 * - **Set `VITE_API_BASE_URL`:** full origin, e.g. `http://localhost:3000`, for a remote API or when
 *   not using the proxy (CORS must allow the SPA origin on the backend).
 */
export const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/$/, '')

const API_PREFIX = '/api/v1'

function appendQuery(
  pathname: string,
  query?: Record<string, string | number | boolean | undefined | null>
): string {
  if (!query) return pathname
  const params = new URLSearchParams()
  for (const [key, raw] of Object.entries(query)) {
    if (raw === undefined || raw === null || raw === '') continue
    params.set(key, String(raw))
  }
  const qs = params.toString()
  return qs ? `${pathname}?${qs}` : pathname
}

/** Path under `/api/v1` plus optional query; returns URL string for `fetch`. */
export function buildApiUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>
): string {
  const p = path.startsWith('/') ? path : `/${path}`
  const pathAndQuery = appendQuery(`${API_PREFIX}${p}`, query)
  if (!apiBaseUrl) return pathAndQuery
  return `${apiBaseUrl}${pathAndQuery}`
}

/** Root health endpoint (not under `/api/v1`). */
export function buildHealthUrl(): string {
  if (!apiBaseUrl) return '/health'
  return `${apiBaseUrl}/health`
}

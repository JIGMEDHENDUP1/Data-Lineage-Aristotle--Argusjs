import 'dotenv/config'

const nodeEnv = process.env.NODE_ENV ?? 'development'
const port = Number(process.env.PORT) || 3000

export const env = {
  nodeEnv,
  port,
  isProduction: nodeEnv === 'production',
  /** Base URL for Aristotle v4 API. */
  aristotleApiBaseUrl: (process.env.ARISTOTLE_API_BASE_URL ?? 'http://localhost:8000/api/v4').trim().replace(/\/$/, ''),
  /** Base URL for Aristotle web app (used for link generation). */
  aristotleAppBaseUrl: (process.env.ARISTOTLE_APP_BASE_URL ?? 'http://localhost:8000/account/home').trim().replace(/\/$/, ''),
  /** Optional Aristotle API token for authenticated requests. */
  aristotleApiToken: (process.env.ARISTOTLE_API_TOKEN ?? '').trim(),
  /**
   * Optional path to a directory containing the built frontend SPA (the
   * contents of `frontend/dist` after running `npm run build` in the frontend).
   *
   * When set, the BFF additionally serves:
   *   - The SPA's static assets (JS bundles, CSS, favicon).
   *   - `/aristotle-manifest.json` — needed for Aristotle Argus app registration.
   *   - A history-mode SPA fallback for any non-API route.
   *
   * This turns the backend into a self-contained single-origin Argus app host,
   * which is the deployment model Aristotle expects (the app iframe URL must
   * serve both the UI and whatever API the UI talks to).
   *
   * Empty in dev — Vite serves the frontend on a separate port and proxies
   * `/api` and `/health` to this backend.
   */
  staticRoot: (process.env.FRONTEND_DIST_DIR ?? '').trim(),
}

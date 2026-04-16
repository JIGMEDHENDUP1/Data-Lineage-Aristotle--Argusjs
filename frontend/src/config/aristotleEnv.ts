/**
 * Aristotle/Argus environment configuration.
 *
 * The app operates in one of three modes for talking to Aristotle metadata:
 *
 *   1. argus-iframe  — embedded inside the Aristotle Argus host (Toolbox → Apps).
 *                      ArgusJS handshakes with the parent frame via postMessage
 *                      to obtain a JWT; all credentials are managed by ArgusJS.
 *                      This is the production mode once the app is registered.
 *
 *   2. dev-token     — standalone local dev against a reachable Aristotle (e.g.
 *                      http://localhost:8000). Populate VITE_ARISTOTLE_DEV_MDR_URL
 *                      and VITE_ARISTOTLE_DEV_API_TOKEN and the frontend builds an
 *                      ArgusJS-compatible client directly, using the same `Token <x>`
 *                      authorization pattern ArgusJS uses for local testing.
 *                      See: argusjs/argus.js line 9 (string token → `Token ${token}`).
 *
 *   3. bff-only      — no ArgusJS; only the BFF backend (/api/v1/*) is used.
 *                      The one frontend feature that calls Aristotle directly —
 *                      the semantic chain drill-down in useSemanticDetail — fails
 *                      gracefully (chain.value stays null, error.value is set).
 */

/**
 * Base path for the Aristotle v4 metadata endpoints.
 * Append `/dataset`, `/distribution`, etc. to get per-type list/detail URLs.
 */
export const aristotleMetadataPathPrefix = (
  import.meta.env.VITE_ARISTOTLE_METADATA_PATH_PREFIX ?? '/api/v4/metadata'
)
  .trim()
  .replace(/\/$/, '')

/** Defensive timeout so init does not hang forever outside an Argus host iframe. */
export const argusInitTimeoutMs = Number(import.meta.env.VITE_ARGUS_INIT_TIMEOUT_MS ?? 5000)

/**
 * Dev-token mode: if both `VITE_ARISTOTLE_DEV_MDR_URL` and
 * `VITE_ARISTOTLE_DEV_API_TOKEN` are set, the ArgusJS client is built directly
 * from these values, bypassing the iframe handshake. Intended only for local
 * development — never ship a production build with these env vars baked in.
 */
export const aristotleDevMdrUrl = (import.meta.env.VITE_ARISTOTLE_DEV_MDR_URL ?? '')
  .trim()
  .replace(/\/$/, '')

export const aristotleDevApiToken = (import.meta.env.VITE_ARISTOTLE_DEV_API_TOKEN ?? '').trim()

export const aristotleDevStewardshipOrg = (
  import.meta.env.VITE_ARISTOTLE_DEV_STEWARDSHIP_ORG ?? ''
).trim()

/** True when both required dev-token env vars are present. */
export const hasDevTokenCredentials: boolean =
  aristotleDevMdrUrl.length > 0 && aristotleDevApiToken.length > 0

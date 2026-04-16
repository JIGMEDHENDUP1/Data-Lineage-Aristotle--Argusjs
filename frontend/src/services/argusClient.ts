import { reactive } from 'vue'
import { initArgusJS } from 'argusjs'
import {
  argusInitTimeoutMs,
  aristotleDevApiToken,
  aristotleDevMdrUrl,
  aristotleDevStewardshipOrg,
  hasDevTokenCredentials,
} from '@/config/aristotleEnv'

/**
 * The surface area of an ArgusJS client as consumed by this app.
 * Matches the runtime shape returned by `initArgusJS()` (see argusjs/argus.js).
 */
export interface ArgusClient {
  get: (url: string) => Promise<Response>
  post: (url: string, data: unknown) => Promise<Response>
  put: (url: string, data: unknown) => Promise<Response>
  patch: (url: string, data: unknown) => Promise<Response>
  delete: (url: string) => Promise<Response>
  graphQL: (query: string) => Promise<Response>
  mdrUrl: () => string
  stewardshipOrganisation: () => string | null
}

export type ArgusInitStatus = 'idle' | 'loading' | 'success' | 'failed' | 'timeout' | 'disabled'

/**
 * Which credential pathway produced the active client.
 *  - `argus-iframe`: ArgusJS handshake with the Aristotle host frame.
 *  - `dev-token`:    local API token from VITE_ARISTOTLE_DEV_* env vars.
 *  - `none`:         not initialised (standalone BFF-only mode).
 */
export type ArgusMode = 'argus-iframe' | 'dev-token' | 'none'

export interface ArgusDiagnostics {
  status: ArgusInitStatus
  /** True when running inside a cross-origin iframe (typical Argus host embed). */
  insideArgusEnv: boolean
  /** True when VITE_ARISTOTLE_DEV_MDR_URL + VITE_ARISTOTLE_DEV_API_TOKEN are set. */
  hasDevCredentials: boolean
  mode: ArgusMode
  errorMessage: string | null
  mdrUrl: string | null
  stewardshipOrg: string | null
}

export const argusDiagnostics: ArgusDiagnostics = reactive({
  status: 'idle',
  insideArgusEnv: detectArgusEnvironment(),
  hasDevCredentials: hasDevTokenCredentials,
  mode: 'none',
  errorMessage: null,
  mdrUrl: null,
  stewardshipOrg: null,
})

function detectArgusEnvironment(): boolean {
  try {
    return window.self !== window.top
  } catch {
    // Access to `window.top` threw — means a cross-origin parent frame, i.e.
    // we are embedded. Treat as "inside Argus".
    return true
  }
}

let argusClientPromise: Promise<ArgusClient> | null = null

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`ArgusJS init timed out after ${timeoutMs}ms`))
    }, timeoutMs)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        window.clearTimeout(timer)
        reject(err)
      }
    )
  })
}

function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && err.message.includes('timed out')
}

/**
 * Build an ArgusJS-compatible client directly from a local API token + MDR URL.
 *
 * This mirrors the auth pattern ArgusJS itself uses in local-token mode
 * (see `argus.js` line 9: string token → `Authorization: Token ${token}`), and
 * is the exact same pattern the Aristotle API accepts for API-token auth. It
 * lets the frontend call Aristotle without needing to be embedded in the Argus
 * host frame during local development.
 *
 * NEVER ship a production build with VITE_ARISTOTLE_DEV_API_TOKEN baked in.
 */
function buildDevTokenClient(mdrUrl: string, token: string, stewardshipOrg: string): ArgusClient {
  const authHeader = `Token ${token}`
  const base = mdrUrl.replace(/\/$/, '')
  const jsonHeaders = {
    'Content-Type': 'application/json; charset=UTF-8',
    Authorization: authHeader,
  }

  const graphqlHeaders = {
    Accept: 'application/json',
    'Content-Type': 'application/graphql',
    Authorization: authHeader,
  }

  return {
    get: (url) => fetch(`${base}${url}`, { method: 'GET', headers: { Authorization: authHeader } }),
    post: (url, data) =>
      fetch(`${base}${url}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(data) }),
    put: (url, data) =>
      fetch(`${base}${url}`, { method: 'PUT', headers: jsonHeaders, body: JSON.stringify(data) }),
    patch: (url, data) =>
      fetch(`${base}${url}`, { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify(data) }),
    delete: (url) =>
      fetch(`${base}${url}`, { method: 'DELETE', headers: { Authorization: authHeader } }),
    graphQL: (query) =>
      fetch(`${base}/api/graphql/json`, { method: 'POST', headers: graphqlHeaders, body: query }),
    mdrUrl: () => base,
    stewardshipOrganisation: () => (stewardshipOrg.length > 0 ? stewardshipOrg : null),
  }
}

/**
 * Return the ArgusJS client for this session.
 *
 * Resolution order:
 *   1. If inside a cross-origin iframe → ArgusJS handshake (argus-iframe mode).
 *   2. Else if dev credentials are set  → local dev-token client.
 *   3. Else                            → reject with a clear error.
 *
 * Memoised — only runs once per page load. Includes init timeout protection
 * so BFF-only pages never hang waiting for a handshake that will never arrive.
 */
export function getArgusClient(): Promise<ArgusClient> {
  if (argusClientPromise) return argusClientPromise

  if (argusDiagnostics.insideArgusEnv) {
    argusDiagnostics.status = 'loading'
    argusDiagnostics.mode = 'argus-iframe'
    argusDiagnostics.errorMessage = null
    console.info('[argus] init starting (iframe mode, timeout %dms)', argusInitTimeoutMs)

    argusClientPromise = withTimeout(initArgusJS() as Promise<ArgusClient>, argusInitTimeoutMs)
      .then((client) => {
        argusDiagnostics.status = 'success'
        argusDiagnostics.mdrUrl = client.mdrUrl()
        argusDiagnostics.stewardshipOrg = client.stewardshipOrganisation()
        console.info(
          '[argus] init success (mdrUrl=%s, org=%s)',
          argusDiagnostics.mdrUrl,
          argusDiagnostics.stewardshipOrg
        )
        return client
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err)
        argusDiagnostics.status = isTimeoutError(err) ? 'timeout' : 'failed'
        argusDiagnostics.errorMessage = msg
        console.warn('[argus] init %s: %s', argusDiagnostics.status, msg)
        throw err
      })
    return argusClientPromise
  }

  if (hasDevTokenCredentials) {
    argusDiagnostics.status = 'success'
    argusDiagnostics.mode = 'dev-token'
    const client = buildDevTokenClient(
      aristotleDevMdrUrl,
      aristotleDevApiToken,
      aristotleDevStewardshipOrg
    )
    argusDiagnostics.mdrUrl = client.mdrUrl()
    argusDiagnostics.stewardshipOrg = client.stewardshipOrganisation()
    argusDiagnostics.errorMessage = null
    console.info(
      '[argus] dev-token mode active (mdrUrl=%s, org=%s)',
      argusDiagnostics.mdrUrl,
      argusDiagnostics.stewardshipOrg
    )
    argusClientPromise = Promise.resolve(client)
    return argusClientPromise
  }

  argusDiagnostics.status = 'disabled'
  argusDiagnostics.mode = 'none'
  argusDiagnostics.errorMessage =
    'ArgusJS not initialised: not running inside an Argus host and no dev-token credentials provided.'
  const err = new Error(argusDiagnostics.errorMessage)
  argusClientPromise = Promise.reject(err)
  // Swallow the unhandled-rejection warning that would fire before any consumer awaits.
  argusClientPromise.catch(() => {})
  return argusClientPromise
}

/** Check if ArgusJS initialised successfully. Useful for conditional UI. */
export function isArgusReady(): boolean {
  return argusDiagnostics.status === 'success'
}

/**
 * Eagerly attempt ArgusJS initialisation (call on app mount). Non-blocking:
 * failures are silent and surfaced via `argusDiagnostics`. Skips the attempt
 * entirely when neither pathway is available, avoiding a pointless timeout.
 */
export function tryInitArgus(): void {
  if (argusDiagnostics.insideArgusEnv) {
    getArgusClient().catch(() => {
      // Silently handled — diagnostics already updated.
    })
    return
  }
  if (hasDevTokenCredentials) {
    // Synchronous in practice — resolve eagerly to populate diagnostics.
    getArgusClient().catch(() => {
      // Unreachable, but keep the safety net.
    })
    return
  }
  argusDiagnostics.status = 'idle'
  argusDiagnostics.mode = 'none'
  console.info(
    '[argus] Standalone BFF-only mode — ArgusJS skipped (not in iframe, no dev credentials)'
  )
}

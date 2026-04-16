/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * API origin without trailing slash, e.g. `http://localhost:3000`.
   * Leave unset for same-origin `/api/v1` + `/health` (Vite proxy in dev).
   */
  readonly VITE_API_BASE_URL?: string
  /**
   * Where to proxy `/api` and `/health` during `vite dev` (must match backend `PORT`).
   */
  readonly VITE_PROXY_TARGET?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

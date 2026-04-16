import { buildHealthUrl } from '@/config/apiEnv'
import type { HealthResponse } from '@/types/common'

/**
 * Non-versioned BFF health check (`GET /health`, not under `/api/v1`).
 * Uses the same base URL rules as `apiClient` via `buildHealthUrl`.
 */
export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(buildHealthUrl(), { headers: { Accept: 'application/json' } })
  if (!res.ok) {
    throw new Error(`Health check failed: ${res.status}`)
  }
  return (await res.json()) as HealthResponse
}

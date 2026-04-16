/**
 * Entity BFF — `GET /api/v1/entities/*` (see backend entity routes).
 *
 * All requests route through the backend BFF. The backend handles
 * provider selection (mock vs Aristotle) based on LINEAGE_PROVIDER env.
 */
import { apiGetJson } from '@/services/apiClient'
import type { EntityDetailDto, EntitySearchResponse, EntityType } from '@/types/entity'

export async function searchEntities(params: {
  q: string
  /** Single value or list (sent as comma-separated, matching Express `types=a,b`). */
  types?: string | string[]
  limit?: number
}): Promise<EntitySearchResponse> {
  const types =
    params.types === undefined
      ? undefined
      : Array.isArray(params.types)
        ? params.types.join(',')
        : params.types
  return apiGetJson<EntitySearchResponse>('/entities/search', {
    q: params.q,
    types,
    limit: params.limit,
  })
}

/**
 * @param typeHint  Ignored — the backend resolves entity types internally.
 */
export async function getEntityById(id: string, _typeHint?: EntityType): Promise<EntityDetailDto> {
  return apiGetJson<EntityDetailDto>(`/entities/${encodeURIComponent(id)}`)
}

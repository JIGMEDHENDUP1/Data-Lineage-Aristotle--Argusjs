/**
 * Lineage BFF — wraps GET/POST under `/api/v1/lineage/*`.
 *
 * All requests route through the backend BFF. The backend handles
 * Aristotle API communication and data processing.
 */
import { apiGetJson, apiPostJson } from '@/services/apiClient'
import type {
  ColumnLineageResponse,
  ImpactAnalysisResponse,
  ImpactDirection,
  LineageDirection,
  LineageGraphResponse,
  LineageLayer,
  LineageDegreeParam,
  PostLineageEdgesBody,
  PostLineageEdgesResponse,
} from '@/types/lineage'
import type { ColumnLineageDetailResponse } from '@/types/columnLineageDetail'

export type { LineageDegreeParam } from '@/types/lineage'

export async function fetchLineageGraph(params: {
  center: string
  direction: LineageDirection
  degree: LineageDegreeParam
  layer?: LineageLayer
}): Promise<LineageGraphResponse> {
  return apiGetJson<LineageGraphResponse>('/lineage/graph', {
    center: params.center,
    direction: params.direction,
    degree: params.degree,
    layer: params.layer ?? 'DATASET',
  })
}

export async function fetchImpactAnalysis(params: {
  center: string
  direction: ImpactDirection
  degree: LineageDegreeParam
  mode?: 'exact' | 'fast'
  page?: number
  pageSize?: number
}): Promise<ImpactAnalysisResponse> {
  return apiGetJson<ImpactAnalysisResponse>('/lineage/impact', {
    center: params.center,
    direction: params.direction,
    degree: params.degree,
    mode: params.mode ?? 'exact',
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 50,
  })
}

export async function fetchColumnLineage(params: {
  dataset: string
  fieldPath: string
  direction: LineageDirection
  degree: LineageDegreeParam
}): Promise<ColumnLineageResponse> {
  return apiGetJson<ColumnLineageResponse>('/lineage/column', {
    dataset: params.dataset,
    fieldPath: params.fieldPath,
    direction: params.direction,
    degree: params.degree,
  })
}

/**
 * Fetch detailed column lineage for a distribution.
 */
export async function fetchColumnLineageDetail(params: {
  distributionId: string
  includeInferred?: boolean
}): Promise<ColumnLineageDetailResponse> {
  return apiGetJson<ColumnLineageDetailResponse>('/lineage/column-detail', {
    distributionId: params.distributionId,
    includeInferred: params.includeInferred !== false ? 'true' : 'false',
  })
}

export async function postLineageEdges(
  body: PostLineageEdgesBody,
  options?: { actor?: string }
): Promise<PostLineageEdgesResponse> {
  const headers: Record<string, string> = {}
  if (options?.actor) {
    headers['x-lineage-user'] = options.actor
  }
  return apiPostJson<PostLineageEdgesResponse, PostLineageEdgesBody>('/lineage/edges', body, {
    headers,
  })
}

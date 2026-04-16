/**
 * Types for the column lineage detail API endpoint.
 * GET /lineage/column-detail?distributionId=<id>
 */

export interface ColumnDetailEntry {
  ddepId: string
  path: string
  type: string
  order: number
  dataElementId: string | null
  dataElementName: string | null
  semantic: unknown | null
  hasExplicitLineage: boolean
}

export interface ColumnLineageEdge {
  /** 'explicit' for lineage_relationships, 'inferred' for runtime inference */
  type: 'explicit' | 'inferred'
  /** 0.0–1.0 confidence score */
  confidence: number
  /** Why this edge exists (e.g. 'lineage_relationships', 'data_element_exact_match') */
  reason: string
  sourceDistributionId: string | null
  sourceDistributionName: string | null
  sourcePathId: string | null
  sourceLogicalPath: string | null
  sourceDataElementId: string | null
  targetDistributionId: string
  targetPathId: string | null
  targetLogicalPath: string
  targetDataElementId: string | null
}

export interface UpstreamDistributionSummary {
  id: string
  name: string
  type: string
  columnCount: number
}

export interface ColumnLineageDetailResponse {
  columns: ColumnDetailEntry[]
  edges: ColumnLineageEdge[]
  upstreamDistributions: UpstreamDistributionSummary[]
}

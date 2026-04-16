import type { LineageDegreeParam } from '@/services/lineageApi'
import type { GraphRenderPayload, GraphRenderNode, LineageGraphEntityKind } from '@/types/graphRenderModel'
import type { LineageDirection } from '@/types/lineage'

/**
 * ═══════════════════════════════════════════════════════════════════════
 *  RELATIONSHIP TAXONOMY — used by the node details panel
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every edge incident to the selected node falls into exactly ONE bucket:
 *
 *   SAME-LEVEL LINEAGE (peer data flow at the same metadata layer)
 *     • sameLevelUpstream    — data flows FROM another peer INTO this node
 *     • sameLevelDownstream  — data flows FROM this node INTO another peer
 *
 *   STRUCTURAL CONTAINMENT (parent ↔ child — NOT data flow)
 *     • parents   — entities that CONTAIN / OWN this node
 *                   (e.g. a distribution's parent dataset)
 *     • children  — entities CONTAINED / OWNED by this node
 *                   (e.g. a dataset's child distributions)
 *
 *   CROSS-LEVEL LINEAGE (lineage edges that span different metadata layers)
 *     • crossLevelUpstream    — e.g. distribution lineage terminating at a dataset
 *     • crossLevelDownstream  — e.g. dataset lineage reaching into a distribution
 *
 * Each bucket is further partitioned by the OTHER END's entityKind so the
 * UI can render precisely-labelled groups like "Upstream datasets (3)" or
 * "Parent dataset".
 * ═══════════════════════════════════════════════════════════════════════
 */

/** A single related node (id + resolved display label). */
export interface RelatedNodeRef {
  id: string
  label: string
}

/**
 * Items of the same entity kind that sit in the same relationship bucket.
 * `items` is a bounded preview; `count` is the total; `moreCount` is
 * anything beyond the preview.
 */
export interface NeighborKindGroup {
  entityKind: LineageGraphEntityKind
  items: RelatedNodeRef[]
  count: number
  moreCount: number
}

/**
 * All relationships incident to the selected node, cleanly separated so
 * peer lineage, structural hierarchy, and cross-layer lineage never
 * collide in the UI.
 */
export interface LineageNodeRelationships {
  sameLevelUpstream: NeighborKindGroup[]
  sameLevelDownstream: NeighborKindGroup[]
  parents: NeighborKindGroup[]
  children: NeighborKindGroup[]
  crossLevelUpstream: NeighborKindGroup[]
  crossLevelDownstream: NeighborKindGroup[]
  /** Total number of edges incident to the selected node (dedup by edge id). */
  totalIncidentEdges: number
}

/** Rolled-up evidence / confidence for edges incident to the selected node. */
export interface LineageNodeEdgeQualitySummary {
  evidenceCounts: Array<{ evidenceType: string; count: number }>
  confidenceMin: number | null
  confidenceMax: number | null
  lockedCount: number
  sourcePreview: string | null
  manualEdgeCount: number
  automaticEdgeCount: number
  latestLastUpdated: string | null
  latestUpdatedBy: string | null
}

/** Optional registry enrichment (datasets / distributions). */
export interface LineageNodeEnrichmentState {
  loading: boolean
  error: string | null
  description: string | null
  fieldCount: number | null
}

/**
 * View-model for `LineageNodeDetailsPanel`.
 */
export interface LineageNodeDetailsModel {
  node: GraphRenderNode
  graphLayer: LineageGraphEntityKind
  graphDirection: LineageDirection
  graphDegreeLabel: string
  centerId: string | null
  centerLabel: string | null
  relationships: LineageNodeRelationships | null
  incidentEdgeCount: number
  edgeQuality: LineageNodeEdgeQualitySummary | null
  enrichment: LineageNodeEnrichmentState
}

export interface BuildLineageNodeDetailsInput {
  node: GraphRenderNode | null
  payload: GraphRenderPayload | null
  graphDirection: LineageDirection
  graphDegreeParam: LineageDegreeParam
  graphDegreeNumeric?: number
  enrichment: LineageNodeEnrichmentState
}

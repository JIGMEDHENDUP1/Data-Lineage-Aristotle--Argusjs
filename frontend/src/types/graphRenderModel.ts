/**
 * Presentation model for lineage graph UIs — decoupled from raw BFF DTOs.
 * Adapters map API responses → this shape; render components consume only this.
 */

export type LineageGraphEntityKind = 'DATASET' | 'DISTRIBUTION' | 'COLUMN' | 'DATAELEMENT' | 'FIELD'

/** Node chip / future canvas vertex */
export interface GraphRenderNode {
  id: string
  label: string
  entityKind: LineageGraphEntityKind
  exists: boolean
  isCenter: boolean
  owner?: string | null
  platform?: string | null
  /** Optional second line (e.g. column field path in column mode). */
  subLabel?: string | null
}

/** Edge row / future canvas link */
export interface GraphRenderEdge {
  id: string
  fromId: string
  toId: string
  entityKind: LineageGraphEntityKind
  edgeKind: string
  evidenceType: string
  confidence: number | null
  source: string | null
  manualLocked?: boolean
  /** From BFF edge DTO — shown consistently with column lineage audit. */
  lastUpdated?: string | null
  updatedBy?: string | null
  /** Pass-through for custom `resolveEdgeMeta` hooks */
  raw?: unknown
}

export type GraphEdgeMetaVariant = 'default' | 'muted' | 'accent'

/** Small badge / pill for edge rows (hook output). */
export interface GraphEdgeMetaBadge {
  key: string
  text: string
  variant?: GraphEdgeMetaVariant
}

export interface GraphRenderPayload {
  /** Which explorer mode produced this payload (dataset / distribution / column). */
  viewMode: LineageGraphEntityKind
  centerId: string
  nodes: GraphRenderNode[]
  edges: GraphRenderEdge[]
  warnings: Array<{ code: string; message: string }>
}

export type EdgeMetaResolver = (edge: GraphRenderEdge) => GraphEdgeMetaBadge[]

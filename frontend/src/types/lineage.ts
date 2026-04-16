/** Lineage / graph DTOs — align with backend BFF (mock). */

import type { EntitySummaryDto, EntityType } from './entity'

export type LineageDirection = 'UPSTREAM' | 'DOWNSTREAM' | 'BOTH'

export type LineageLayer = 'DATASET' | 'DISTRIBUTION'

export type LineageDegreeParam = '1' | '2' | '3' | '3PLUS'

export type EvidenceType =
  | 'OPENLINEAGE_EVENT'
  | 'SQL_PARSE'
  | 'NAME_MATCH'
  | 'MANUAL'

export interface AuditMetadataDto {
  createdAt: string
  lastUpdated: string
  updatedBy: string
  actorType: 'SYSTEM' | 'USER' | 'SERVICE'
  rationale?: string
}

export interface GraphNodeDto {
  id: string
  type: EntityType | LineageLayer | string
  name: string
  exists: boolean
  owner?: string | null
  platform?: string | null
}

export interface LineageEdgeDto {
  id: string
  layer: LineageLayer | 'COLUMN'
  from: string
  to: string
  edgeKind: string
  evidenceType: EvidenceType | string
  confidence: number | null
  source: string | null
  evidenceRef: Record<string, unknown> | null
  audit: AuditMetadataDto
  lastUpdated: string
  updatedBy: string | null
  manualLocked: boolean
}

export interface LineageGraphResponse {
  center: string
  direction: LineageDirection
  degree: number
  layer: LineageLayer
  nodes: GraphNodeDto[]
  edges: LineageEdgeDto[]
  cursors: { upstream: string | null; downstream: string | null }
  hasMore: { upstream: boolean; downstream: boolean }
  warnings: Array<{ code: string; message: string }>
}

export type ImpactDirection = 'UPSTREAM' | 'DOWNSTREAM'

export interface ImpactRowDto {
  entity: EntitySummaryDto
  hop: number
  pathSummary: string
}

export interface ImpactAnalysisResponse {
  center: string
  direction: ImpactDirection
  degree: number
  mode: 'exact' | 'fast'
  total: number
  page: number
  pageSize: number
  rows: ImpactRowDto[]
  warnings: Array<{ code: string; message: string }>
}

export interface ColumnRefDto {
  datasetId: string
  fieldPath: string
}

export interface ColumnLineageEdgeDto {
  id: string
  layer: 'COLUMN'
  from: ColumnRefDto
  to: ColumnRefDto
  transformOperation: string | null
  evidenceType: string
  confidenceScore: number
  source: string | null
  evidenceRef: Record<string, unknown> | null
  audit: AuditMetadataDto
  lastUpdated: string
  updatedBy: string | null
}

export interface ColumnLineageResponse {
  center: ColumnRefDto
  direction: LineageDirection
  degree: number
  datasetNodes: GraphNodeDto[]
  columnEdges: ColumnLineageEdgeDto[]
  cursors: { upstream: string | null; downstream: string | null }
  hasMore: { upstream: boolean; downstream: boolean }
  warnings: Array<{ code: string; message: string }>
}

/** Matches backend `lineageEdgeService` operation shapes. */
export type LineageEdgeOperation =
  | { op: 'remove'; edgeId: string }
  | {
      op: 'add'
      scope: 'dataset'
      from: string
      to: string
      edgeKind?: string
      confidence?: number
      rationale?: string
      source?: string
      evidenceRef?: Record<string, unknown>
    }
  | {
      op: 'add'
      scope: 'distribution'
      from: string
      to: string
      edgeKind?: string
      confidence?: number
      rationale?: string
      source?: string
      evidenceRef?: Record<string, unknown>
    }
  | {
      op: 'add'
      scope: 'column'
      from: ColumnRefDto
      to: ColumnRefDto
      transformOperation?: string | null
      confidenceScore?: number
      rationale?: string
      source?: string
      evidenceRef?: Record<string, unknown>
    }

export interface PostLineageEdgesBody {
  operations: LineageEdgeOperation[]
}

export interface AppliedLineageOperationDto {
  op: string
  edgeId?: string
  scope?: string
}

export interface PostLineageEdgesResponse {
  ok: boolean
  applied: AppliedLineageOperationDto[]
  actor: string
}

export type EntityType = 'DATASET' | 'DISTRIBUTION' | 'DATAELEMENT' | 'FIELD'

/**
 * A resolved lineage relationship from a lineage_relationships UUID.
 * Produced by the backend after cross-distribution DDEP UUID resolution.
 */
export interface ResolvedLineageRelationship {
  sourcePathId: string
  sourceLogicalPath: string | null
  sourceDistributionId: string | null
  sourceDistributionName: string | null
  sourceDataElementId: string | null
}

/**
 * A field/column within a distribution (or dataset in mock mode).
 */
export interface FieldDef {
  path: string
  type: string
  dataElementId?: string | null
  order?: number | null
  specificInformation?: string | null
  lineageDetails?: string | null
  /** Raw lineage_relationships UUIDs from the Aristotle API */
  lineageRelationships?: unknown[]
  /** DDEP UUID of this field entry */
  ddepId?: string | null
  /** Resolved structured column lineage from lineage_relationships UUIDs (populated by backend) */
  resolvedLineageRelationships?: ResolvedLineageRelationship[]
}

export interface ColumnLineageRef {
  sourceDistributionName: string
  sourceDistributionId: string | null
  sourceFieldName: string
  sourceFieldEntryId: string | null
  transformation: string | null
}

export interface EntitySummaryDto {
  id: string
  type: EntityType
  name: string
  exists: boolean
  owner: string | null
  platform: string | null
  parentId?: string | null
}

export interface EntitySearchResponse {
  results: EntitySummaryDto[]
  count: number
}

export interface EntityDetailDto extends EntitySummaryDto {
  description: string | null
  fields: FieldDef[]
}

// ═══════════════════════════════════════════════════════════════════════
//  SEMANTIC LAYER TYPES (ISO/IEC 11179)
// ═══════════════════════════════════════════════════════════════════════

/** Lightweight reference: { id, name } */
export interface MetadataRef {
  id: string
  name: string
}

/** DataElement = DataElementConcept + ValueDomain */
export interface DataElementDetail {
  id: string
  name: string
  definition: string | null
  dataElementConcept: MetadataRef | null
  valueDomain: MetadataRef | null
}

/** DataElementConcept = ObjectClass + Property */
export interface DataElementConceptDetail {
  id: string
  name: string
  definition: string | null
  objectClass: MetadataRef | null
  property: MetadataRef | null
}

/** ValueDomain — how data is recorded */
export interface ValueDomainDetail {
  id: string
  name: string
  definition: string | null
  dataType: MetadataRef | null
  unitOfMeasure: MetadataRef | null
  maximumLength: number | null
  format: string | null
  permissibleValues: Array<{ value: string; meaning: string }>
}

/**
 * Full semantic chain for a column/field, resolved lazily.
 */
export interface ColumnSemanticChain {
  dataElement: DataElementDetail | null
  dataElementConcept: DataElementConceptDetail | null
  valueDomain: ValueDomainDetail | null
}

/**
 * Extended semantic chain used by the Aristotle semantic API layer.
 * Superset of ColumnSemanticChain with additional resolved references.
 */
export interface SemanticChain {
  dataElement?: { id: string; name: string; definition: string | null }
  dataElementConcept?: { id: string; name: string; definition: string | null }
  objectClass?: { id: string; name: string; definition: string | null }
  property?: { id: string; name: string; definition: string | null }
  valueDomain?: { id: string; name: string; definition: string | null; format: string | null }
  dataType?: { id: string; name: string }
  unitOfMeasure?: { id: string; name: string }
  permissibleValues?: Array<{ value: string; meaning: string | null; order: number | null }>
}

// ── Governance metadata DTOs ─────────────────────────────────────────

export interface WorkgroupDto {
  id: number | string
  name: string
  [k: string]: unknown
}

export interface RegistrationAuthorityDto {
  id: number | string
  name: string
  [k: string]: unknown
}

export interface OrganisationDto {
  id: number | string
  name: string
  [k: string]: unknown
}

// ── Semantic detail types for drill-down ─────────────────────────────

export interface ObjectClassDetail {
  id: string | number
  name: string
  definition?: string
  [k: string]: unknown
}

export interface PropertyDetail {
  id: string | number
  name: string
  definition?: string
  [k: string]: unknown
}

export interface DataTypeDetail {
  id: string | number
  name: string
  [k: string]: unknown
}

export interface UnitOfMeasureDetail {
  id: string | number
  name: string
  symbol?: string
  [k: string]: unknown
}

export interface ConceptualDomainDetail {
  id: string | number
  name: string
  definition?: string
  [k: string]: unknown
}

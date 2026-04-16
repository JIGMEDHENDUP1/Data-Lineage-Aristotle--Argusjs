/**
 * JSDoc contracts aligned with the BFF / frontend DTOs (documentation only).
 * @module types
 */

/**
 * @typedef {'DATASET' | 'DISTRIBUTION' | 'FIELD' | 'DATA_ELEMENT' | 'DATA_ELEMENT_CONCEPT' | 'VALUE_DOMAIN' | 'OBJECT_CLASS' | 'PROPERTY' | 'DATA_TYPE' | 'UNIT_OF_MEASURE'} EntityType
 */

/**
 * @typedef {Object} ResolvedLineageRelationship
 * @property {string} sourcePathId — UUID of the source DDEP entry
 * @property {string|null} sourceLogicalPath — resolved display name of source column
 * @property {string|null} sourceDistributionId — resolved numeric ID of owning distribution
 * @property {string|null} sourceDistributionName — resolved name of owning distribution
 * @property {string|null} sourceDataElementId — resolved DE ID of source column
 */

/**
 * @typedef {Object} FieldDef
 * @property {string} path
 * @property {string} type
 * @property {string | null} [dataElementId]
 * @property {number | null} [order]
 * @property {string | null} [specificInformation]
 * @property {string | null} [lineageDetails]
 * @property {unknown[]} [lineageRelationships] — raw lineage_relationships UUIDs from Aristotle API
 * @property {string | null} [ddepId] — UUID of this DDEP entry
 * @property {ResolvedLineageRelationship[]} [resolvedLineageRelationships] — resolved structured column lineage
 */

/**
 * @typedef {Object} EntityRecord
 * @property {string} id
 * @property {EntityType} type
 * @property {string} name
 * @property {boolean} exists
 * @property {string | null} [owner]
 * @property {string | null} [platform]
 * @property {string | null} [description]
 * @property {string | null} [parentId]
 * @property {string | null} [uuid]
 * @property {FieldDef[]} [fields]
 */

/**
 * @typedef {Object} ColumnRef
 * @property {string} datasetId
 * @property {string} fieldPath
 */

/**
 * @typedef {'DATASET' | 'DISTRIBUTION'} EdgeLayer
 */

/**
 * @typedef {'SYSTEM' | 'USER' | 'SERVICE'} ActorType
 */

/**
 * Provenance + audit trail for an edge (BFF DTOs mirror this shape).
 * @typedef {Object} AuditMetadata
 * @property {string} createdAt ISO-8601
 * @property {string} lastUpdated ISO-8601
 * @property {string} updatedBy User email or service principal id
 * @property {ActorType} actorType
 * @property {string} [rationale] Why a human asserted or changed the edge
 */

/**
 * @typedef {Object} DatasetEdgeRecord
 * @property {string} id
 * @property {'DATASET'} layer
 * @property {string} from
 * @property {string} to
 * @property {string} edgeKind
 * @property {string} evidenceType
 * @property {number} [confidence]
 * @property {string} source Logical producer (e.g. openlineage.*, lineage.sqlglot.*)
 * @property {Record<string, unknown>} [evidenceRef] Pointer to run, SQL hash, dbt node, etc.
 * @property {AuditMetadata} audit
 * @property {string} lastUpdated Denormalized from audit.lastUpdated for filtering/sorts
 * @property {string} [updatedBy] Denormalized from audit.updatedBy
 * @property {boolean} [manualLocked]
 */

/**
 * @typedef {Object} DistributionEdgeRecord
 * @property {string} id
 * @property {'DISTRIBUTION'} layer
 * @property {string} from
 * @property {string} to
 * @property {string} edgeKind
 * @property {string} evidenceType
 * @property {number} [confidence]
 * @property {string} source
 * @property {Record<string, unknown>} [evidenceRef]
 * @property {AuditMetadata} audit
 * @property {string} lastUpdated
 * @property {string} [updatedBy]
 * @property {boolean} [manualLocked]
 */

/**
 * @typedef {Object} ColumnEdgeRecord
 * @property {string} id
 * @property {'COLUMN'} layer
 * @property {ColumnRef} from
 * @property {ColumnRef} to
 * @property {string | null} [transformOperation]
 * @property {string} evidenceType
 * @property {number} confidenceScore
 * @property {string} source
 * @property {Record<string, unknown>} [evidenceRef]
 * @property {AuditMetadata} audit
 * @property {string} lastUpdated
 * @property {string} [updatedBy]
 */

/**
 * Read-only lineage metadata used by graph, impact, column, and entity BFF services.
 * A mock implementation reads `mockLineageStore`; an Aristotle implementation
 * would fetch remote metadata and map responses into the same edge/entity record shapes.
 *
 * @typedef {Object} LineageMetadataPort
 * @property {() => DatasetEdgeRecord[]} getDatasetEdges
 * @property {() => DistributionEdgeRecord[]} getDistributionEdges
 * @property {() => ColumnEdgeRecord[]} getColumnEdges
 * @property {() => Map<string, EntityRecord>} getEntitiesById Mutable map reference for mock; Aristotle may return a fresh Map per call.
 * @property {() => EntityRecord[]} listAllEntities Full catalog for search/list (same shapes as store entities).
 */

/**
 * Mutations applied through {@link applyLineageEdgeOperations} (manual edges, soft deletes).
 * Mock: in-memory store. Aristotle: would call remote mutation APIs or queue jobs while keeping HTTP DTOs stable.
 *
 * @typedef {Object} LineageMutationPort
 * @property {(prefix: string) => string} nextEdgeId
 * @property {(edgeId: string) => void} markEdgeRemoved
 * @property {(scope: 'dataset' | 'distribution' | 'column', edge: DatasetEdgeRecord | DistributionEdgeRecord | ColumnEdgeRecord) => void} addManualEdge
 */

/**
 * @typedef {Object} LineagePortsBundle
 * @property {LineageMetadataPort} metadata
 * @property {LineageMutationPort} mutations
 */

export {}

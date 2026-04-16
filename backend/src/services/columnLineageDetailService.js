/**
 * Column lineage detail service.
 *
 * Provides detailed column-to-column lineage for:
 *   1. A single distribution → its columns with upstream column lineage
 *   2. A pair of distributions → column mappings between them
 *
 * Combines:
 *   - Explicit lineage from resolvedLineageRelationships (from lineage_relationships UUIDs)
 *   - Inferred lineage from the column inference engine (runtime-only, clearly marked)
 *
 * Per PDF spec: explicit always overrides inferred; inferred is never persisted.
 */
import { getLineageMetadataPort } from '../lineage/registry.js'
import { inferColumnLineage, extractColumnMeta } from '../lineage/aristotle/columnInferenceEngine.js'

/**
 * Get column lineage details for a distribution.
 *
 * Returns all column edges (explicit + inferred) from upstream distributions
 * to this distribution's columns.
 *
 * @param {object} opts
 * @param {string} opts.distributionId — the target distribution
 * @param {boolean} [opts.includeInferred=true] — whether to include inferred edges
 * @returns {{ columns: object[], edges: object[], upstreamDistributions: object[] }}
 */
export function getDistributionColumnLineage(opts) {
  const { distributionId, includeInferred = true } = opts
  const metadata = getLineageMetadataPort()
  const entitiesById = metadata.getEntitiesById()

  const targetEntity = entitiesById.get(distributionId)
  if (!targetEntity || targetEntity.type !== 'DISTRIBUTION') {
    return { columns: [], edges: [], upstreamDistributions: [] }
  }

  const targetCols = extractColumnMeta(targetEntity)

  // Build column details
  const columns = (targetEntity.fields ?? []).map((f, idx) => ({
    ddepId: f.ddepId ?? `synth-${distributionId}-${idx}`,
    path: f.path,
    type: f.type,
    order: f.order ?? idx,
    dataElementId: f.dataElementId ?? null,
    dataElementName: f.dataElementName ?? null,
    semantic: f.semantic ?? null,
    hasExplicitLineage: (f.resolvedLineageRelationships ?? []).length > 0,
  }))

  // Collect explicit edges from resolvedLineageRelationships
  /** @type {object[]} */
  const edges = []
  const upstreamDistIds = new Set()

  for (const field of (targetEntity.fields ?? [])) {
    const resolved = field.resolvedLineageRelationships ?? []
    for (const rel of resolved) {
      edges.push({
        type: 'explicit',
        confidence: 1.0,
        reason: 'lineage_relationships',
        sourceDistributionId: rel.sourceDistributionId,
        sourceDistributionName: rel.sourceDistributionName ?? rel.sourceDistributionId,
        sourcePathId: rel.sourcePathId,
        sourceLogicalPath: rel.sourceLogicalPath,
        sourceDataElementId: rel.sourceDataElementId,
        targetDistributionId: distributionId,
        targetPathId: field.ddepId ?? null,
        targetLogicalPath: field.path,
        targetDataElementId: field.dataElementId ?? null,
      })
      if (rel.sourceDistributionId) upstreamDistIds.add(rel.sourceDistributionId)
    }
  }

  // Find upstream distributions from distribution-level lineage edges
  const distEdges = metadata.getDistributionEdges()
  for (const edge of distEdges) {
    if (edge.to === distributionId) {
      const fromEntity = entitiesById.get(edge.from)
      if (fromEntity && fromEntity.type === 'DISTRIBUTION') {
        upstreamDistIds.add(edge.from)
      }
    }
  }

  // Also check dataset provenance to find upstream distributions
  // (a distribution's parent dataset's provenance → upstream datasets → their distributions)
  const dsEdges = metadata.getDatasetEdges()
  const parentDatasetId = findParentDataset(distributionId, dsEdges)
  if (parentDatasetId) {
    const upstreamDatasets = new Set()
    for (const edge of dsEdges) {
      if (edge.to === parentDatasetId && edge.edgeKind !== 'DATASET_TO_DISTRIBUTION') {
        upstreamDatasets.add(edge.from)
      }
    }
    // Find distributions that are children of upstream datasets
    for (const edge of dsEdges) {
      if (edge.edgeKind === 'DATASET_TO_DISTRIBUTION' && upstreamDatasets.has(edge.from)) {
        upstreamDistIds.add(edge.to)
      }
    }
  }

  // Infer column lineage from upstream distributions
  if (includeInferred) {
    for (const upDistId of upstreamDistIds) {
      const upEntity = entitiesById.get(upDistId)
      if (!upEntity || upEntity.type !== 'DISTRIBUTION') continue

      const upCols = extractColumnMeta(upEntity)
      if (upCols.length === 0) continue

      const inferredEdges = inferColumnLineage(upCols, targetCols, {
        enableFuzzy: true,
        enablePositional: true,
        fuzzyThreshold: 0.85,
      })

      // Filter out inferred edges where explicit edges already exist for the same target column
      for (const ie of inferredEdges) {
        const hasExplicit = edges.some(
          e => e.type === 'explicit' &&
            e.targetPathId === ie.targetPathId &&
            e.sourcePathId === ie.sourcePathId
        )
        if (!hasExplicit) {
          edges.push(ie)
        }
      }
    }
  }

  // Build upstream distribution summaries
  const upstreamDistributions = []
  for (const distId of upstreamDistIds) {
    const entity = entitiesById.get(distId)
    if (entity) {
      upstreamDistributions.push({
        id: entity.id,
        name: entity.name,
        type: entity.type,
        columnCount: (entity.fields ?? []).length,
      })
    }
  }

  return { columns, edges, upstreamDistributions }
}

/**
 * Find the parent dataset ID for a distribution.
 * @param {string} distId
 * @param {object[]} dsEdges
 * @returns {string|null}
 */
function findParentDataset(distId, dsEdges) {
  for (const edge of dsEdges) {
    if (edge.edgeKind === 'DATASET_TO_DISTRIBUTION' && edge.to === distId) {
      return edge.from
    }
  }
  return null
}

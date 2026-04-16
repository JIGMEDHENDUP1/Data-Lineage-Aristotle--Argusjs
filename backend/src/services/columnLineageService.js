import { collectDirectedSubgraph } from '../lib/graphTraversal.js'
import { getLineageMetadataPort } from '../lineage/registry.js'

/** @returns {import('../types.js').ColumnEdgeRecord[]} */
function getColumnEdges() {
  return getLineageMetadataPort().getColumnEdges()
}

/**
 * @param {import('../types.js').ColumnRef} ref
 */
export function columnKey(ref) {
  return `${ref.datasetId}\u0000${ref.fieldPath}`
}

/**
 * @param {string} key
 * @returns {import('../types.js').ColumnRef}
 */
export function parseColumnKey(key) {
  const [datasetId, fieldPath] = key.split('\u0000')
  return { datasetId, fieldPath }
}

/**
 * @param {object} opts
 * @param {string} opts.datasetId
 * @param {string} opts.fieldPath
 * @param {'UPSTREAM' | 'DOWNSTREAM' | 'BOTH'} opts.direction
 * @param {number} opts.degree
 */
export function getColumnLineageGraph(opts) {
  const { datasetId, fieldPath, direction, degree } = opts
  const center = columnKey({ datasetId, fieldPath })

  const raw = getColumnEdges()
  const synthetic = raw.map((e) => ({
    id: e.id,
    from: columnKey(e.from),
    to: columnKey(e.to),
    _raw: e,
  }))

  const { nodeIds, edges: sub } = collectDirectedSubgraph(
    direction,
    synthetic,
    center,
    degree
  )

  const metadata = getLineageMetadataPort()
  const entitiesById = metadata.getEntitiesById()
  const datasetIds = new Set()
  datasetIds.add(datasetId)
  for (const nk of nodeIds) {
    const { datasetId: ds } = parseColumnKey(nk)
    datasetIds.add(ds)
  }

  const datasetNodes = [...datasetIds].map((id) => {
    const row = entitiesById.get(id)
    if (!row) {
      return {
        id,
        type: 'DATASET',
        name: 'Unknown',
        exists: false,
      }
    }
    return {
      id: row.id,
      type: 'DATASET',
      name: row.name,
      exists: row.exists,
      owner: row.owner ?? null,
      platform: row.platform ?? null,
    }
  })

  const columnEdges = sub.map((e) => {
    const r = synthetic.find((x) => x.id === e.id)?._raw
    if (!r) {
      return null
    }
    return {
      id: r.id,
      layer: 'COLUMN',
      from: r.from,
      to: r.to,
      transformOperation: r.transformOperation ?? null,
      evidenceType: r.evidenceType,
      confidenceScore: r.confidenceScore,
      source: r.source ?? null,
      evidenceRef: r.evidenceRef ?? null,
      audit: r.audit ?? {
        createdAt: r.lastUpdated,
        lastUpdated: r.lastUpdated,
        updatedBy: r.updatedBy ?? 'unknown',
        actorType: 'SYSTEM',
      },
      lastUpdated: r.lastUpdated,
      updatedBy: r.updatedBy ?? null,
    }
  }).filter(Boolean)

  return {
    center: { datasetId, fieldPath },
    direction,
    degree,
    datasetNodes,
    columnEdges,
    cursors: { upstream: null, downstream: null },
    hasMore: { upstream: false, downstream: false },
    warnings: [],
  }
}

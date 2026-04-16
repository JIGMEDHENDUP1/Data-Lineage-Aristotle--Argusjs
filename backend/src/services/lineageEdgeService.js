/**
 * Lineage edge mutation service.
 *
 * All add/remove operations write directly to Aristotle metadata
 * (provenance_set, distributionprovenance_set,
 * distributiondataelementpath_set.lineage_relationships) via PATCHes.
 * After writing, the BFF cache is invalidated so the next read reflects
 * persisted Aristotle truth.
 */
import { HttpError } from '../lib/httpError.js'
import { getLineageMetadataPort, getLineageMutationPort, getLineagePorts } from '../lineage/registry.js'
import {
  writeDatasetProvenance,
  removeDatasetProvenance,
  writeDistributionProvenance,
  removeDistributionProvenance,
  writeColumnLineage,
  removeColumnLineage,
} from '../lineage/aristotle/aristotleWriter.js'

/**
 * Build a UUID lookup map from the Aristotle provider's entity catalog.
 */
function buildUuidMaps() {
  const metadata = getLineageMetadataPort()
  const entitiesById = metadata.getEntitiesById()
  const idToUuid = new Map()
  const uuidToId = new Map()

  for (const [id, entity] of entitiesById) {
    if (entity.uuid) {
      idToUuid.set(id, entity.uuid)
      uuidToId.set(entity.uuid, id)
    }
  }
  return { idToUuid, uuidToId }
}

/**
 * After writing to Aristotle, invalidate the BFF cache so the next
 * API read reflects the persisted state.
 */
async function refreshAfterWrite() {
  try {
    const ports = getLineagePorts()
    if (typeof ports.refresh === 'function') {
      await ports.refresh()
    }
  } catch (err) {
    console.error('[lineage-edge] Cache refresh after write failed:', err.message)
  }
}

/**
 * Find the edge record by ID from the current snapshot.
 */
function findEdgeById(edgeId) {
  const metadata = getLineageMetadataPort()

  for (const edge of metadata.getDatasetEdges()) {
    if (edge.id === edgeId) return { edge, scope: 'dataset' }
  }
  for (const edge of metadata.getDistributionEdges()) {
    if (edge.id === edgeId) return { edge, scope: 'distribution' }
  }
  for (const edge of metadata.getColumnEdges()) {
    if (edge.id === edgeId) return { edge, scope: 'column' }
  }

  return null
}

/**
 * @param {object} body
 * @param {unknown[]} body.operations
 * @param {string} [actor]
 */
export async function applyLineageEdgeOperations(body, actor = 'lineage-user') {
  const operations = body?.operations
  if (!Array.isArray(operations)) {
    throw new HttpError(400, 'Request body must include an "operations" array')
  }

  const metadata = getLineageMetadataPort()
  const entitiesById = metadata.getEntitiesById()
  const { idToUuid } = buildUuidMaps()
  const applied = []

  for (const op of operations) {
    if (!op || typeof op !== 'object') {
      throw new HttpError(400, 'Each operation must be an object')
    }

    const changeComment = `${actor}: ${op.rationale || 'Lineage edit via Data Lineage App'}`

    if (op.op === 'remove') {
      if (!op.edgeId || typeof op.edgeId !== 'string') {
        throw new HttpError(400, 'remove operation requires string edgeId')
      }

      const found = findEdgeById(op.edgeId)
      if (!found) {
        throw new HttpError(404, `Edge ${op.edgeId} not found in current graph`)
      }

      const { edge, scope } = found
      let result

      if (scope === 'dataset') {
        result = await removeDatasetProvenance({
          fromDatasetId: edge.from,
          toDatasetId: edge.to,
          fromUuid: idToUuid.get(edge.from) || null,
          changeComment,
        })
      } else if (scope === 'distribution') {
        result = await removeDistributionProvenance({
          fromDistId: edge.from,
          toDistId: edge.to,
          fromUuid: idToUuid.get(edge.from) || null,
          changeComment,
        })
      } else {
        const mutations = getLineageMutationPort()
        mutations.markEdgeRemoved(op.edgeId)
        applied.push({ op: 'remove', edgeId: op.edgeId, mode: 'local' })
        continue
      }

      if (!result.success) {
        throw new HttpError(500, `Aristotle write-back failed: ${result.error}`)
      }

      await refreshAfterWrite()
      applied.push({ op: 'remove', edgeId: op.edgeId, mode: 'aristotle' })
      continue
    }

    if (op.op !== 'add') {
      throw new HttpError(400, `Unsupported operation "${op.op}"`)
    }

    const scope = op.scope

    if (scope === 'dataset') {
      const from = op.from
      const to = op.to
      if (!from || !to) {
        throw new HttpError(400, 'dataset add requires from and to')
      }
      assertEntityExists(entitiesById, from, 'DATASET')
      assertEntityExists(entitiesById, to, 'DATASET')

      const result = await writeDatasetProvenance({
        fromDatasetId: from,
        toDatasetId: to,
        fromUuid: idToUuid.get(from) || null,
        toUuid: idToUuid.get(to) || null,
        generation: op.rationale
          ? `<p>${escapeHtml(op.rationale)}</p>`
          : `<p>Added via Data Lineage App by ${escapeHtml(actor)}</p>`,
        changeComment,
      })

      if (!result.success) {
        throw new HttpError(500, `Aristotle write-back failed: ${result.error}`)
      }

      await refreshAfterWrite()
      applied.push({ op: 'add', scope: 'dataset', mode: 'aristotle' })
      continue
    }

    if (scope === 'distribution') {
      const from = op.from
      const to = op.to
      if (!from || !to) {
        throw new HttpError(400, 'distribution add requires from and to')
      }
      assertEntityExists(entitiesById, from, 'DISTRIBUTION')
      assertEntityExists(entitiesById, to, 'DISTRIBUTION')

      const result = await writeDistributionProvenance({
        fromDistId: from,
        toDistId: to,
        fromUuid: idToUuid.get(from) || null,
        toUuid: idToUuid.get(to) || null,
        generation: op.rationale
          ? `<p>${escapeHtml(op.rationale)}</p>`
          : `<p>Added via Data Lineage App by ${escapeHtml(actor)}</p>`,
        changeComment,
      })

      if (!result.success) {
        throw new HttpError(500, `Aristotle write-back failed: ${result.error}`)
      }

      await refreshAfterWrite()
      applied.push({ op: 'add', scope: 'distribution', mode: 'aristotle' })
      continue
    }

    if (scope === 'column') {
      const from = op.from
      const to = op.to
      if (!from?.distributionId || !from?.ddepId || !to?.distributionId || !to?.ddepId) {
        throw new HttpError(
          400,
          'column add requires from and to as { distributionId, ddepId }'
        )
      }

      const result = await writeColumnLineage({
        targetDistributionId: to.distributionId,
        targetDdepId: to.ddepId,
        sourceDdepId: from.ddepId,
        changeComment,
      })

      if (!result.success) {
        throw new HttpError(500, `Aristotle write-back failed: ${result.error}`)
      }

      await refreshAfterWrite()
      applied.push({ op: 'add', scope: 'column', mode: 'aristotle' })
      continue
    }

    throw new HttpError(400, `Unsupported scope "${scope}"`)
  }

  return { applied, actor, provider: 'aristotle' }
}

// ── Helpers ─────────────────────────────────────────────────────────

function assertEntityExists(entitiesById, id, expectedType) {
  const entity = entitiesById.get(id)
  if (!entity) {
    throw new HttpError(400, `Unknown entity id: ${id}`)
  }
  if (expectedType && entity.type !== expectedType) {
    throw new HttpError(400, `Entity ${id} is ${entity.type}, expected ${expectedType}`)
  }
}

function escapeHtml(str) {
  if (typeof str !== 'string') return ''
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

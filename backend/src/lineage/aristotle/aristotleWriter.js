/**
 * Aristotle metadata write-back — PATCHes lineage changes into native
 * Aristotle v4 metadata fields so the lineage app acts as a specialised
 * editing surface rather than maintaining a separate edge store.
 *
 * MAPPING RULES (from PDF contract):
 *
 *   dataset→dataset lineage
 *     → PATCH /api/v4/metadata/dataset/<id>
 *       body: { provenance_set: [ { source_datasets: [<uuid>, …], generation: "…" } ] }
 *
 *   dataset→distribution structure
 *     → PATCH /api/v4/metadata/dataset/<id>
 *       body: { datasetdistributiongroup_set: { datasetdistributionpath_set: [ { distribution: <id> } ] } }
 *
 *   distribution→distribution lineage
 *     → PATCH /api/v4/metadata/distribution/<id>
 *       body: { distributionprovenance_set: [ { source_distributions: [<uuid>, …], generation: "…" } ] }
 *
 *   column→column lineage
 *     → PATCH /api/v4/metadata/distribution/<id>
 *       body: { distributiondataelementpath_set: [ { id: <ddep-uuid>, lineage_relationships: [<ddep-uuid>, …] } ] }
 *
 * IMPORTANT: We use PATCH (not PUT) to only update the fields we care about.
 * All PATCHes include a `change_comment` for audit trail.
 *
 * UUID resolution: The Aristotle API uses UUIDs for top-level concept FKs
 * (per PDF). We maintain a numericId→UUID map from the listing scan and
 * use UUIDs in provenance source_datasets/source_distributions arrays.
 */
import { env } from '../../config/env.js'
import { fetchAristotleDetail } from './aristotleFetcher.js'

/**
 * Send a PATCH request to the Aristotle v4 API.
 * @param {string} path — relative path (e.g. `/metadata/dataset/123`)
 * @param {Record<string, unknown>} body — JSON body
 * @returns {Promise<Record<string, unknown>>}
 */
async function aristotlePatch(path, body) {
  const base = env.aristotleApiBaseUrl.replace(/\/$/, '')
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const fullUrl = `${base}${cleanPath}`

  const headers = {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
  }
  if (env.aristotleApiToken) {
    headers['Authorization'] = `Token ${env.aristotleApiToken}`
  }

  console.log(`[aristotle-writer] PATCH ${fullUrl}`, JSON.stringify(body).slice(0, 500))

  const res = await fetch(fullUrl, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(body),
  })

  const text = await res.text().catch(() => '')
  if (!res.ok) {
    console.error(`[aristotle-writer] PATCH ${fullUrl} failed: ${res.status}`, text.slice(0, 500))
    throw new Error(`Aristotle API PATCH ${res.status}: ${text.slice(0, 200)}`)
  }

  try {
    return text ? JSON.parse(text) : {}
  } catch {
    return {}
  }
}

/**
 * Add a dataset→dataset provenance edge.
 *
 * Reads current provenance_set, appends the source_dataset UUID,
 * and PATCHes the target dataset.
 *
 * Per PDF: provenance_set[*].source_datasets → upstream dataset UUIDs
 *
 * @param {object} params
 * @param {string} params.fromDatasetId — upstream dataset numeric ID
 * @param {string} params.toDatasetId — downstream dataset numeric ID
 * @param {string|null} params.fromUuid — UUID of upstream dataset (if known)
 * @param {string|null} params.toUuid — UUID of downstream dataset (if known)
 * @param {string} [params.generation] — provenance generation description
 * @param {string} [params.changeComment] — audit trail comment
 * @returns {Promise<{ success: boolean, detail?: unknown, error?: string }>}
 */
export async function writeDatasetProvenance({
  fromDatasetId,
  toDatasetId,
  fromUuid,
  toUuid,
  generation,
  changeComment,
}) {
  try {
    // Fetch current state of the target (downstream) dataset
    const detail = await fetchAristotleDetail('dataset', toDatasetId)
    if (!detail) {
      return { success: false, error: `Target dataset ${toDatasetId} not found` }
    }

    // The source reference should be a UUID if available, else numeric ID
    const sourceRef = fromUuid || fromDatasetId

    // Build updated provenance_set
    const existingProv = Array.isArray(detail.provenance_set) ? detail.provenance_set : []

    // Check if there's already a provenance entry — append to existing or create new
    let updated = false
    const newProvSet = existingProv.map(prov => {
      if (!prov || typeof prov !== 'object') return prov
      const sources = Array.isArray(prov.source_datasets) ? [...prov.source_datasets] : []
      // Check if source already exists
      const alreadyExists = sources.some(s => {
        const id = typeof s === 'string' ? s : (s && typeof s === 'object' ? String(s.id ?? s) : '')
        return id === sourceRef || id === fromDatasetId || id === fromUuid
      })
      if (!alreadyExists && !updated) {
        sources.push(sourceRef)
        updated = true
        return { ...prov, source_datasets: sources }
      }
      return prov
    })

    // If no existing provenance entry was updated, add a new one
    if (!updated) {
      newProvSet.push({
        source_datasets: [sourceRef],
        generation: generation || `<p>Added via Data Lineage App</p>`,
        release_date: null,
      })
    }

    const body = {
      provenance_set: newProvSet,
      change_comment: changeComment || 'Lineage edge added via Data Lineage App',
    }

    const result = await aristotlePatch(`/metadata/dataset/${toDatasetId}`, body)
    return { success: true, detail: result }
  } catch (err) {
    console.error('[aristotle-writer] writeDatasetProvenance error:', err.message)
    return { success: false, error: err.message }
  }
}

/**
 * Remove a dataset→dataset provenance edge.
 *
 * Reads current provenance_set, removes the source_dataset reference,
 * and PATCHes the target dataset.
 *
 * @param {object} params
 * @param {string} params.fromDatasetId — upstream dataset numeric ID
 * @param {string} params.toDatasetId — downstream dataset numeric ID
 * @param {string|null} params.fromUuid — UUID of upstream dataset (if known)
 * @param {string} [params.changeComment]
 * @returns {Promise<{ success: boolean, detail?: unknown, error?: string }>}
 */
export async function removeDatasetProvenance({
  fromDatasetId,
  toDatasetId,
  fromUuid,
  changeComment,
}) {
  try {
    const detail = await fetchAristotleDetail('dataset', toDatasetId)
    if (!detail) {
      return { success: false, error: `Target dataset ${toDatasetId} not found` }
    }

    const existingProv = Array.isArray(detail.provenance_set) ? detail.provenance_set : []

    // Remove the source from all provenance entries
    const idsToRemove = new Set([fromDatasetId])
    if (fromUuid) idsToRemove.add(fromUuid)

    const newProvSet = existingProv.map(prov => {
      if (!prov || typeof prov !== 'object') return prov
      const sources = Array.isArray(prov.source_datasets) ? prov.source_datasets : []
      const filtered = sources.filter(s => {
        const id = typeof s === 'string' ? s : (s && typeof s === 'object' ? String(s.id ?? s) : '')
        return !idsToRemove.has(id)
      })
      return { ...prov, source_datasets: filtered }
    }).filter(prov => {
      // Remove empty provenance entries
      const sources = Array.isArray(prov?.source_datasets) ? prov.source_datasets : []
      const dists = Array.isArray(prov?.source_distributions) ? prov.source_distributions : []
      return sources.length > 0 || dists.length > 0
    })

    const body = {
      provenance_set: newProvSet,
      change_comment: changeComment || 'Lineage edge removed via Data Lineage App',
    }

    const result = await aristotlePatch(`/metadata/dataset/${toDatasetId}`, body)
    return { success: true, detail: result }
  } catch (err) {
    console.error('[aristotle-writer] removeDatasetProvenance error:', err.message)
    return { success: false, error: err.message }
  }
}

/**
 * Add a distribution→distribution provenance edge.
 *
 * Per PDF: distributionprovenance_set[*].source_distributions → upstream dist UUIDs
 *
 * @param {object} params
 * @param {string} params.fromDistId — upstream distribution numeric ID
 * @param {string} params.toDistId — downstream distribution numeric ID
 * @param {string|null} params.fromUuid
 * @param {string|null} params.toUuid
 * @param {string} [params.generation]
 * @param {string} [params.changeComment]
 * @returns {Promise<{ success: boolean, detail?: unknown, error?: string }>}
 */
export async function writeDistributionProvenance({
  fromDistId,
  toDistId,
  fromUuid,
  toUuid,
  generation,
  changeComment,
}) {
  try {
    const detail = await fetchAristotleDetail('distribution', toDistId)
    if (!detail) {
      return { success: false, error: `Target distribution ${toDistId} not found` }
    }

    const sourceRef = fromUuid || fromDistId
    const existingProv = Array.isArray(detail.distributionprovenance_set)
      ? detail.distributionprovenance_set
      : (Array.isArray(detail.provenance_set) ? detail.provenance_set : [])

    let updated = false
    const newProvSet = existingProv.map(prov => {
      if (!prov || typeof prov !== 'object') return prov
      const sources = Array.isArray(prov.source_distributions) ? [...prov.source_distributions] : []
      const alreadyExists = sources.some(s => {
        const id = typeof s === 'string' ? s : (s && typeof s === 'object' ? String(s.id ?? s) : '')
        return id === sourceRef || id === fromDistId || id === fromUuid
      })
      if (!alreadyExists && !updated) {
        sources.push(sourceRef)
        updated = true
        return { ...prov, source_distributions: sources }
      }
      return prov
    })

    if (!updated) {
      newProvSet.push({
        source_distributions: [sourceRef],
        generation: generation || `<p>Added via Data Lineage App</p>`,
        release_date: null,
      })
    }

    const body = {
      distributionprovenance_set: newProvSet,
      change_comment: changeComment || 'Distribution lineage edge added via Data Lineage App',
    }

    const result = await aristotlePatch(`/metadata/distribution/${toDistId}`, body)
    return { success: true, detail: result }
  } catch (err) {
    console.error('[aristotle-writer] writeDistributionProvenance error:', err.message)
    return { success: false, error: err.message }
  }
}

/**
 * Remove a distribution→distribution provenance edge.
 *
 * @param {object} params
 * @param {string} params.fromDistId
 * @param {string} params.toDistId
 * @param {string|null} params.fromUuid
 * @param {string} [params.changeComment]
 * @returns {Promise<{ success: boolean, detail?: unknown, error?: string }>}
 */
export async function removeDistributionProvenance({
  fromDistId,
  toDistId,
  fromUuid,
  changeComment,
}) {
  try {
    const detail = await fetchAristotleDetail('distribution', toDistId)
    if (!detail) {
      return { success: false, error: `Target distribution ${toDistId} not found` }
    }

    const existingProv = Array.isArray(detail.distributionprovenance_set)
      ? detail.distributionprovenance_set
      : (Array.isArray(detail.provenance_set) ? detail.provenance_set : [])

    const idsToRemove = new Set([fromDistId])
    if (fromUuid) idsToRemove.add(fromUuid)

    const newProvSet = existingProv.map(prov => {
      if (!prov || typeof prov !== 'object') return prov
      const sources = Array.isArray(prov.source_distributions) ? prov.source_distributions : []
      const filtered = sources.filter(s => {
        const id = typeof s === 'string' ? s : (s && typeof s === 'object' ? String(s.id ?? s) : '')
        return !idsToRemove.has(id)
      })
      return { ...prov, source_distributions: filtered }
    }).filter(prov => {
      const sources = Array.isArray(prov?.source_distributions) ? prov.source_distributions : []
      const dsSources = Array.isArray(prov?.source_datasets) ? prov.source_datasets : []
      return sources.length > 0 || dsSources.length > 0
    })

    const body = {
      distributionprovenance_set: newProvSet,
      change_comment: changeComment || 'Distribution lineage edge removed via Data Lineage App',
    }

    const result = await aristotlePatch(`/metadata/distribution/${toDistId}`, body)
    return { success: true, detail: result }
  } catch (err) {
    console.error('[aristotle-writer] removeDistributionProvenance error:', err.message)
    return { success: false, error: err.message }
  }
}

/**
 * Add a column→column lineage relationship.
 *
 * Per PDF: distributiondataelementpath_set[*].lineage_relationships[]
 * are UUID strings pointing to source DDEP entries.
 *
 * This PATCHes the target distribution's distributiondataelementpath_set
 * to add the source DDEP UUID to the target DDEP's lineage_relationships.
 *
 * @param {object} params
 * @param {string} params.targetDistributionId — numeric ID of distribution owning the target column
 * @param {string} params.targetDdepId — UUID of the target DDEP entry
 * @param {string} params.sourceDdepId — UUID of the source DDEP entry to add
 * @param {string} [params.changeComment]
 * @returns {Promise<{ success: boolean, detail?: unknown, error?: string }>}
 */
export async function writeColumnLineage({
  targetDistributionId,
  targetDdepId,
  sourceDdepId,
  changeComment,
}) {
  try {
    const detail = await fetchAristotleDetail('distribution', targetDistributionId)
    if (!detail) {
      return { success: false, error: `Target distribution ${targetDistributionId} not found` }
    }

    const ddepSet = Array.isArray(detail.distributiondataelementpath_set)
      ? detail.distributiondataelementpath_set
      : []

    let found = false
    const newDdepSet = ddepSet.map(dep => {
      if (!dep || typeof dep !== 'object') return dep
      if (String(dep.id) !== targetDdepId) return dep

      found = true
      const existing = Array.isArray(dep.lineage_relationships) ? [...dep.lineage_relationships] : []
      if (!existing.includes(sourceDdepId)) {
        existing.push(sourceDdepId)
      }
      return { ...dep, lineage_relationships: existing }
    })

    if (!found) {
      return { success: false, error: `Target DDEP ${targetDdepId} not found in distribution ${targetDistributionId}` }
    }

    const body = {
      distributiondataelementpath_set: newDdepSet,
      change_comment: changeComment || 'Column lineage added via Data Lineage App',
    }

    const result = await aristotlePatch(`/metadata/distribution/${targetDistributionId}`, body)
    return { success: true, detail: result }
  } catch (err) {
    console.error('[aristotle-writer] writeColumnLineage error:', err.message)
    return { success: false, error: err.message }
  }
}

/**
 * Remove a column→column lineage relationship.
 *
 * @param {object} params
 * @param {string} params.targetDistributionId
 * @param {string} params.targetDdepId
 * @param {string} params.sourceDdepId
 * @param {string} [params.changeComment]
 * @returns {Promise<{ success: boolean, detail?: unknown, error?: string }>}
 */
export async function removeColumnLineage({
  targetDistributionId,
  targetDdepId,
  sourceDdepId,
  changeComment,
}) {
  try {
    const detail = await fetchAristotleDetail('distribution', targetDistributionId)
    if (!detail) {
      return { success: false, error: `Target distribution ${targetDistributionId} not found` }
    }

    const ddepSet = Array.isArray(detail.distributiondataelementpath_set)
      ? detail.distributiondataelementpath_set
      : []

    let found = false
    const newDdepSet = ddepSet.map(dep => {
      if (!dep || typeof dep !== 'object') return dep
      if (String(dep.id) !== targetDdepId) return dep

      found = true
      const existing = Array.isArray(dep.lineage_relationships) ? dep.lineage_relationships : []
      const filtered = existing.filter(uuid => String(uuid) !== sourceDdepId)
      return { ...dep, lineage_relationships: filtered }
    })

    if (!found) {
      return { success: false, error: `Target DDEP ${targetDdepId} not found in distribution ${targetDistributionId}` }
    }

    const body = {
      distributiondataelementpath_set: newDdepSet,
      change_comment: changeComment || 'Column lineage removed via Data Lineage App',
    }

    const result = await aristotlePatch(`/metadata/distribution/${targetDistributionId}`, body)
    return { success: true, detail: result }
  } catch (err) {
    console.error('[aristotle-writer] removeColumnLineage error:', err.message)
    return { success: false, error: err.message }
  }
}

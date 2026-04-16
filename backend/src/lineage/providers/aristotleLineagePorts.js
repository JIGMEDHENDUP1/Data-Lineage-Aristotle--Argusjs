/**
 * Aristotle provider — LIVE MODE with semantic resolution.
 *
 * Re-fetches from Aristotle on every request (with 2s TTL cache).
 * Resolves data element names and full semantic chains server-side.
 *
 * UUID → numeric ID normalisation:
 *   The Aristotle API uses UUIDs for top-level concept foreign keys
 *   (e.g. provenance_set[*].source_datasets are UUID strings per the PDF).
 *   We build a uuidToId map from listing responses and apply it to all
 *   edge endpoints AND node hints so the entity map is always keyed by
 *   numeric ID, never by UUID.
 *
 * Column lineage (lineage_relationships):
 *   lineage_relationships entries are DDEP UUIDs pointing to source columns.
 *   We resolve them cross-distribution by building a global DDEP UUID map
 *   and attaching resolved columnLineage metadata to each distribution entity.
 */
import { fetchAristotleDetail, fetchAllAristotleListing } from '../aristotle/aristotleFetcher.js'
import {
  extractFromDataset,
  extractFromDistribution,
  extractDistributionFields,
  resolveRefId,
  resolveRefName,
} from '../aristotle/edgeExtractor.js'

const BATCH_SIZE = 10

// ── Manual edge storage ──────────────────────────────────────────────
const manualDatasetEdges = []
const manualDistributionEdges = []
const manualColumnEdges = []
const removedEdgeIds = new Set()
let seq = 1

// ── Helpers ──────────────────────────────────────────────────────────
let edgeSeq = 0
function nextAutoEdgeId() { return `ari-${++edgeSeq}` }

function syntheticAudit() {
  const ts = new Date().toISOString()
  return { createdAt: ts, lastUpdated: ts, updatedBy: 'aristotle-metadata', actorType: 'SYSTEM' }
}

function entityFromDetail(id, raw, type, fields) {
  const uuid = typeof raw.uuid === 'string' ? raw.uuid : null
  return {
    id, type,
    name: String(raw.name ?? raw.short_name ?? raw.display_name ?? id),
    exists: true,
    owner: typeof raw.owner === 'string' ? raw.owner : null,
    platform: null,
    description: typeof raw.definition === 'string' ? raw.definition
      : typeof raw.description === 'string' ? raw.description : null,
    parentId: null,
    uuid,
    fields: fields ?? [],
  }
}

function toEdgeRecord(ce) {
  const audit = syntheticAudit()
  // Use deterministic ID based on from::to::edgeKind so IDs survive cache refreshes.
  // This prevents 404s when the frontend tries to remove an edge after an add+refresh.
  const id = `ari-${ce.fromId}-${ce.toId}-${ce.edgeKind}`.replace(/[^a-zA-Z0-9_-]/g, '_')
  return {
    id, layer: ce.layer, from: ce.fromId, to: ce.toId,
    edgeKind: ce.edgeKind, evidenceType: 'ARISTOTLE_METADATA', confidence: 1,
    source: `aristotle:${ce.evidenceSourceField}`, evidenceRef: null,
    audit, lastUpdated: audit.lastUpdated, updatedBy: null, manualLocked: false,
  }
}

/**
 * Apply the uuidToId map to both endpoints of a canonical edge and recompute the key.
 * This ensures provenance edges that reference UUIDs are normalised to numeric IDs
 * before being stored, matching the entity map keys.
 */
function normalizeEdgeIds(ce, uuidToId) {
  const fromId = uuidToId.get(ce.fromId) ?? ce.fromId
  const toId = uuidToId.get(ce.toId) ?? ce.toId
  if (fromId === ce.fromId && toId === ce.toId) return ce
  return { ...ce, fromId, toId, key: `${fromId}::${toId}::${ce.edgeKind}` }
}

/**
 * Apply the uuidToId map to a node hint.
 */
function normalizeNodeHint(hint, uuidToId) {
  const id = uuidToId.get(hint.id) ?? hint.id
  if (id === hint.id) return hint
  return { ...hint, id }
}

// ── Semantic resolution ──────────────────────────────────────────────

/** Per-scan DE detail cache (cleared at the start of each fetchLive call). */
let deCache = new Map()

async function resolveDataElementDetail(deId) {
  if (!deId) return null
  if (deCache.has(deId)) return deCache.get(deId)
  const de = await fetchAristotleDetail('dataelement', deId)
  deCache.set(deId, de)
  return de
}

/**
 * Resolve the full semantic chain for a data element.
 * Per the PDF:
 *   DE → DEC (→ ObjectClass + Property)
 *   DE → ValueDomain (→ DataType + UOM)
 *
 * Top-level concept FKs use UUID strings; we try multiple casing variants
 * as Aristotle serialisers differ between camelCase and snake_case.
 */
async function resolveSemanticForField(deId) {
  if (!deId) return { name: null, semantic: null }

  const de = await resolveDataElementDetail(deId)
  if (!de) return { name: null, semantic: null }

  const deName = String(de.name ?? de.short_name ?? deId)
  const deDef = typeof de.definition === 'string' ? de.definition : null

  const semantic = {
    dataElementName: deName,
    dataElementDefinition: deDef,
    dataElementConceptName: null,
    dataElementConceptDefinition: null,
    objectClassName: null,
    propertyName: null,
    valueDomainName: null,
    dataTypeName: null,
    unitOfMeasureName: null,
  }

  // Resolve DataElementConcept (camelCase and snake_case variants)
  const decId = resolveRefId(de.dataElementConcept ?? de.data_element_concept ?? de.dataelementconcept)
  if (decId) {
    const dec = await fetchAristotleDetail('dataelementconcept', decId)
    if (dec) {
      semantic.dataElementConceptName = String(dec.name ?? decId)
      semantic.dataElementConceptDefinition = typeof dec.definition === 'string' ? dec.definition : null

      // Object Class
      const ocId = resolveRefId(dec.objectClass ?? dec.object_class ?? dec.objectclass)
      if (ocId) {
        const oc = await fetchAristotleDetail('objectclass', ocId)
        if (oc) semantic.objectClassName = String(oc.name ?? ocId)
      }

      // Property
      const propId = resolveRefId(dec.property)
      if (propId) {
        const prop = await fetchAristotleDetail('property', propId)
        if (prop) semantic.propertyName = String(prop.name ?? propId)
      }
    }
  }

  // Resolve ValueDomain
  const vdId = resolveRefId(de.valueDomain ?? de.value_domain ?? de.valuedomain)
  if (vdId) {
    const vd = await fetchAristotleDetail('valuedomain', vdId)
    if (vd) {
      semantic.valueDomainName = String(vd.name ?? vdId)

      // Data Type
      const dtId = resolveRefId(vd.dataType ?? vd.data_type ?? vd.datatype)
      if (dtId) {
        const dt = await fetchAristotleDetail('datatype', dtId)
        if (dt) semantic.dataTypeName = String(dt.name ?? dtId)
      }

      // Unit of Measure
      const uomId = resolveRefId(vd.unitOfMeasure ?? vd.unit_of_measure ?? vd.unitofmeasure)
      if (uomId) {
        const uom = await fetchAristotleDetail('unitofmeasure', uomId)
        if (uom) semantic.unitOfMeasureName = String(uom.name ?? uomId)
      }
    }
  }

  return { name: deName, semantic }
}

/**
 * Enrich fields with resolved data element names and semantic chains.
 * Replaces generic fallback paths (column_N, DE:<id>) with the resolved DE name.
 */
async function enrichFieldsWithSemantics(fields) {
  const enriched = []
  for (const field of fields) {
    if (field.dataElementId) {
      const { name, semantic } = await resolveSemanticForField(field.dataElementId)
      const isFallbackPath = /^(field_|column_|DE:)/.test(field.path)
      enriched.push({
        ...field,
        path: isFallbackPath && name ? name : field.path,
        dataElementName: name,
        semantic,
      })
    } else {
      enriched.push({ ...field, dataElementName: null, semantic: null })
    }
  }
  return enriched
}

// ── Live fetch ───────────────────────────────────────────────────────

async function fetchLive() {
  const entities = new Map()
  const edgeMap = new Map()
  const uuidToId = new Map()

  // Global DDEP UUID → metadata map for cross-distribution resolution
  // Maps DDEP UUID → { logicalPath, distributionId, dataElementId, distributionName }
  const globalDdepMap = new Map()

  // Pending column lineage entries to resolve after all distributions are scanned
  const pendingColumnLineage = []

  // Clear per-scan DE cache so stale data doesn't carry over between refreshes
  deCache = new Map()

  // ── 1. Build UUID → numeric ID map from dataset listing ──
  const datasetListing = await fetchAllAristotleListing('dataset')
  for (const item of datasetListing) {
    const numId = String(item.id ?? '')
    const uuid = typeof item.uuid === 'string' ? item.uuid : null
    if (numId && uuid) uuidToId.set(uuid, numId)
  }

  // ── 2. Build UUID → numeric ID map from distribution listing ──
  const distListing = await fetchAllAristotleListing('distribution')
  for (const item of distListing) {
    const numId = String(item.id ?? '')
    const uuid = typeof item.uuid === 'string' ? item.uuid : null
    if (numId && uuid) uuidToId.set(uuid, numId)
  }

  // ── 3. Fetch dataset details and extract edges ──
  for (let i = 0; i < datasetListing.length; i += BATCH_SIZE) {
    const batch = datasetListing.slice(i, i + BATCH_SIZE)
    await Promise.all(batch.map(async (item) => {
      const id = String(item.id ?? '')
      if (!id) return
      const detail = await fetchAristotleDetail('dataset', id)
      if (!detail) return

      const numId = String(detail.id ?? id)
      const uuid = typeof detail.uuid === 'string' ? detail.uuid : null
      if (uuid && numId) uuidToId.set(uuid, numId)

      entities.set(numId, entityFromDetail(numId, detail, 'DATASET'))

      const { edges, nodeHints } = extractFromDataset(detail, numId)

      for (const ce of edges) {
        // Normalise UUID references in edge endpoints to numeric IDs
        const norm = normalizeEdgeIds(ce, uuidToId)
        if (!edgeMap.has(norm.key)) edgeMap.set(norm.key, norm)
      }

      for (const hint of nodeHints) {
        // Normalise UUID references in node hints to numeric IDs
        const normHint = normalizeNodeHint(hint, uuidToId)
        if (!entities.has(normHint.id)) {
          entities.set(normHint.id, {
            id: normHint.id, type: normHint.type, name: normHint.name,
            exists: true, owner: null, platform: null, description: null,
            parentId: null, uuid: typeof item.uuid === 'string' ? item.uuid : null, fields: [],
          })
        }
      }
    }))
  }

  // ── 4. Fetch distribution details, extract edges, build global DDEP map ──
  for (let i = 0; i < distListing.length; i += BATCH_SIZE) {
    const batch = distListing.slice(i, i + BATCH_SIZE)
    await Promise.all(batch.map(async (item) => {
      const id = String(item.id ?? '')
      if (!id) return
      const detail = await fetchAristotleDetail('distribution', id)
      if (!detail) return

      const numId = String(detail.id ?? id)
      const uuid = typeof detail.uuid === 'string' ? detail.uuid : null
      if (uuid && numId) uuidToId.set(uuid, numId)

      const distName = String(detail.name ?? detail.short_name ?? detail.display_name ?? numId)

      // Register all DDEPs from this distribution into the global map
      if (Array.isArray(detail.distributiondataelementpath_set)) {
        for (const dep of detail.distributiondataelementpath_set) {
          if (!dep || typeof dep !== 'object') continue
          const ddepUuid = typeof dep.id === 'string' ? dep.id : null
          if (ddepUuid) {
            const logicalPath = typeof dep.logical_path === 'string' && dep.logical_path.trim()
              ? dep.logical_path.trim() : null
            const deId = resolveRefId(dep.data_element)
            const deName = resolveRefName(dep.data_element, '')
            globalDdepMap.set(ddepUuid, {
              logicalPath: logicalPath || deName || (deId ? `DE:${deId}` : null),
              distributionId: numId,
              distributionName: distName,
              dataElementId: deId,
            })
          }
        }
      }

      const rawFields = extractDistributionFields(detail, numId)
      const fields = await enrichFieldsWithSemantics(rawFields)
      entities.set(numId, entityFromDetail(numId, detail, 'DISTRIBUTION', fields))

      const { edges, nodeHints, columnLineage } = extractFromDistribution(detail, numId)

      // Collect column lineage entries for cross-distribution resolution
      if (columnLineage && columnLineage.length > 0) {
        pendingColumnLineage.push(...columnLineage)
      }

      for (const ce of edges) {
        const norm = normalizeEdgeIds(ce, uuidToId)
        if (!edgeMap.has(norm.key)) edgeMap.set(norm.key, norm)
      }

      for (const hint of nodeHints) {
        const normHint = normalizeNodeHint(hint, uuidToId)
        if (!entities.has(normHint.id)) {
          entities.set(normHint.id, {
            id: normHint.id, type: normHint.type, name: normHint.name,
            exists: true, owner: null, platform: null, description: null,
            parentId: null, uuid: typeof item.uuid === 'string' ? item.uuid : null, fields: [],
          })
        }
      }
    }))
  }

  // ── 4b. Resolve pending column lineage entries using the global DDEP map ──
  // Group resolved column lineage by target distribution ID
  const resolvedColumnLineageByDist = new Map()

  for (const entry of pendingColumnLineage) {
    // Resolve the source DDEP UUID if not yet resolved locally
    if (!entry.sourceDistributionId && entry.sourcePathId) {
      const sourceMeta = globalDdepMap.get(entry.sourcePathId)
      if (sourceMeta) {
        entry.sourceLogicalPath = sourceMeta.logicalPath
        entry.sourceDistributionId = sourceMeta.distributionId
        entry.sourceDistributionName = sourceMeta.distributionName
        entry.sourceDataElementId = sourceMeta.dataElementId
      } else {
        // Source DDEP not found in any scanned distribution — record as unresolved
        entry.sourceLogicalPath = null
        entry.sourceDistributionId = null
        entry.sourceDistributionName = null
        entry.sourceDataElementId = null
      }
    } else if (entry.sourceDistributionId) {
      // Was resolved locally — look up distribution name
      const distEntity = entities.get(entry.sourceDistributionId)
      entry.sourceDistributionName = distEntity ? distEntity.name : entry.sourceDistributionId
    }

    // Also ensure the source distribution has a COLUMN_FLOW edge
    if (entry.sourceDistributionId && entry.sourceDistributionId !== entry.targetDistributionId) {
      const cfKey = `${entry.sourceDistributionId}::${entry.targetDistributionId}::COLUMN_FLOW`
      if (!edgeMap.has(cfKey)) {
        edgeMap.set(cfKey, {
          key: cfKey,
          fromId: entry.sourceDistributionId,
          toId: entry.targetDistributionId,
          fromType: 'DISTRIBUTION',
          toType: 'DISTRIBUTION',
          edgeKind: 'COLUMN_FLOW',
          layer: 'DISTRIBUTION',
          evidenceSourceField: 'distributiondataelementpath_set.lineage_relationships',
          evidenceEntityId: entry.targetDistributionId,
          directionSemantics: 'CONFIRMED',
          traversable: false,
        })
      }
    }

    // Group by target distribution
    const distId = entry.targetDistributionId
    if (!resolvedColumnLineageByDist.has(distId)) {
      resolvedColumnLineageByDist.set(distId, [])
    }
    resolvedColumnLineageByDist.get(distId).push(entry)
  }

  // ── 4c. Attach resolved column lineage to distribution entity fields ──
  for (const [distId, lineageEntries] of resolvedColumnLineageByDist) {
    const entity = entities.get(distId)
    if (!entity || !entity.fields) continue

    // Build a map: targetLogicalPath → resolved source entries
    const byTargetPath = new Map()
    for (const entry of lineageEntries) {
      const key = entry.targetLogicalPath
      if (!byTargetPath.has(key)) byTargetPath.set(key, [])
      byTargetPath.get(key).push(entry)
    }

    // Attach to each field
    for (const field of entity.fields) {
      const entries = byTargetPath.get(field.path) ?? []
      if (entries.length > 0) {
        field.resolvedLineageRelationships = entries.map(e => ({
          sourcePathId: e.sourcePathId,
          sourceLogicalPath: e.sourceLogicalPath,
          sourceDistributionId: e.sourceDistributionId,
          sourceDistributionName: e.sourceDistributionName ?? e.sourceDistributionId,
          sourceDataElementId: e.sourceDataElementId,
        }))
      }
    }
  }

  // ── 5. Add Data Elements to entity catalog ──
  const deListing = await fetchAllAristotleListing('dataelement')
  for (const item of deListing) {
    const id = String(item.id ?? '')
    if (!id || entities.has(id)) continue
    const uuid = typeof item.uuid === 'string' ? item.uuid : null
    if (uuid && id) uuidToId.set(uuid, id)
    entities.set(id, {
      id, type: 'DATA_ELEMENT',
      name: String(item.name ?? item.display_name ?? id),
      exists: true, owner: null, platform: null,
      description: typeof item.definition === 'string' ? item.definition : null,
      parentId: null, uuid: typeof item.uuid === 'string' ? item.uuid : null, fields: [],
    })
  }

  // ── 6. Do a second pass to re-normalise any edges that referenced UUIDs
  //       from entities not yet seen when the edge was first added ──
  const finalEdgeMap = new Map()
  for (const [, ce] of edgeMap) {
    const norm = normalizeEdgeIds(ce, uuidToId)
    if (!finalEdgeMap.has(norm.key)) finalEdgeMap.set(norm.key, norm)
  }

  // ── 7. Classify edges by layer ──
  const datasetEdges = []
  const distributionEdges = []
  const columnEdges = []
  for (const ce of finalEdgeMap.values()) {
    const record = toEdgeRecord(ce)
    if (ce.layer === 'DATASET') datasetEdges.push(record)
    else if (ce.layer === 'DISTRIBUTION') distributionEdges.push(record)
    else columnEdges.push(record)
  }

  console.log(
    `[aristotle-live] ${entities.size} entities, ` +
    `${datasetEdges.length} ds-edges, ${distributionEdges.length} dist-edges, ` +
    `${columnEdges.length} col-edges, ` +
    `${pendingColumnLineage.length} column-lineage entries resolved`
  )
  return { entities, datasetEdges, distributionEdges, columnEdges }
}

// ── TTL cache ────────────────────────────────────────────────────────
let lastSnapshot = null
let lastFetchTime = 0
const CACHE_TTL_MS = 2000

async function getSnapshot() {
  const now = Date.now()
  if (lastSnapshot && (now - lastFetchTime) < CACHE_TTL_MS) return lastSnapshot
  lastSnapshot = await fetchLive()
  lastFetchTime = Date.now()
  return lastSnapshot
}

// ── Ports ────────────────────────────────────────────────────────────

export function createAristotleLineagePorts() {
  return {
    metadata: {
      getDatasetEdges() {
        const s = lastSnapshot
        if (!s) return [...manualDatasetEdges].filter(e => !removedEdgeIds.has(e.id))
        return [...s.datasetEdges, ...manualDatasetEdges].filter(e => !removedEdgeIds.has(e.id))
      },
      getDistributionEdges() {
        const s = lastSnapshot
        if (!s) return [...manualDistributionEdges].filter(e => !removedEdgeIds.has(e.id))
        return [...s.distributionEdges, ...manualDistributionEdges].filter(e => !removedEdgeIds.has(e.id))
      },
      getColumnEdges() {
        const s = lastSnapshot
        if (!s) return [...manualColumnEdges].filter(e => !removedEdgeIds.has(e.id))
        return [...s.columnEdges, ...manualColumnEdges].filter(e => !removedEdgeIds.has(e.id))
      },
      getEntitiesById() { return lastSnapshot?.entities ?? new Map() },
      listAllEntities() { return lastSnapshot ? [...lastSnapshot.entities.values()] : [] },
    },
    mutations: {
      nextEdgeId(prefix) { const id = `${prefix}-ari-${seq}`; seq += 1; return id },
      markEdgeRemoved(id) { removedEdgeIds.add(id) },
      addManualEdge(scope, edge) {
        if (scope === 'dataset') manualDatasetEdges.push(edge)
        else if (scope === 'distribution') manualDistributionEdges.push(edge)
        else manualColumnEdges.push(edge)
      },
    },
    async initialize() { await getSnapshot() },
    async refresh() { lastSnapshot = null; lastFetchTime = 0; await getSnapshot() },
  }
}

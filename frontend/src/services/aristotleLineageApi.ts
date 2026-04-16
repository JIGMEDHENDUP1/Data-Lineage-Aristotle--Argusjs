/**
 * Aristotle-backed lineage graph adapter — builds a LineageGraphResponse
 * from confirmed Aristotle v4 metadata detail endpoints.
 *
 * GRAPH NODES: Only DATASET and DISTRIBUTION nodes appear in the graph.
 * Fields/columns are displayed in the drawer detail panel, not as graph nodes.
 * Column-level lineage is parsed from `specific_information` HTML and shown
 * in the detail panel via useLineageColumnExplorer.
 *
 * EDGE SEMANTICS:
 *   CONFIRMED: provenance_set.source_datasets → upstream dataset lineage
 *   STRUCTURAL: datasetdistributionpath_set → dataset owns distribution
 *   HEURISTIC: datasetdatasetpath_set → dataset→dataset within groups
 *   DIST_PROVENANCE: distributionprovenance_set → upstream distribution lineage
 *   COLUMN_FLOW: column-level cross-distribution references (from specific_information)
 *
 * IMPORTANT: datasetdistributiongroup_set is a SINGLE OBJECT in the real
 * Aristotle API, not an array. This adapter handles both shapes.
 *
 * COMPLETENESS: This adapter performs a full paginated scan of ALL datasets
 * to build complete bidirectional provenance. Distributions are fetched
 * on-demand during BFS traversal (not bulk-scanned) to avoid overwhelming
 * the ArgusJS iframe channel.
 */
import { aristotleMetadataPathPrefix } from '@/config/aristotleEnv'
import { getArgusClient } from '@/services/argusClient'
import {
  resolveRefId,
  resolveRefName,
  type AristotleDatasetDetail,
  type AristotleDatasetDistributionGroup,
  type AristotleDistributionDetail,
} from '@/types/aristotleMetadata'
import type { EntityType } from '@/types/entity'
import type {
  AuditMetadataDto,
  GraphNodeDto,
  LineageDegreeParam,
  LineageDirection,
  LineageEdgeDto,
  LineageGraphResponse,
  LineageLayer,
} from '@/types/lineage'

type UnknownRecord = Record<string, unknown>

// ── Constants ────────────────────────────────────────────────────────
const FETCH_BATCH_SIZE = 10
// (LISTING_PAGE_SIZE removed — pagination now follows DRF `next` URLs)

let edgeSeq = 0

// ── Canonical edge model ─────────────────────────────────────────────

interface CanonicalEdge {
  key: string
  fromId: string
  toId: string
  fromType: EntityType
  toType: EntityType
  edgeKind: string
  layer: LineageLayer
  evidenceSourceField: string
  evidenceEntityId: string
  directionSemantics: 'CONFIRMED' | 'HEURISTIC'
  traversable: boolean
}

interface NodeHint {
  id: string
  type: EntityType
  name: string
}

interface ExtractionResult {
  edges: CanonicalEdge[]
  nodeHints: NodeHint[]
}

function edgeKey(fromId: string, toId: string, edgeKind: string): string {
  return `${fromId}::${toId}::${edgeKind}`
}

// ── Small helpers ────────────────────────────────────────────────────

function degreeToNum(d: LineageDegreeParam): number {
  if (d === '1') return 1
  if (d === '2') return 2
  if (d === '3') return 3
  return 4
}

function syntheticAudit(): AuditMetadataDto {
  const ts = new Date().toISOString()
  return { createdAt: ts, lastUpdated: ts, updatedBy: 'aristotle-metadata', actorType: 'SYSTEM' }
}

function nextEdgeId(): string {
  return `ari-${++edgeSeq}`
}

function metadataTypePath(t: EntityType): string {
  if (t === 'DISTRIBUTION') return 'distribution'
  if (t === 'DATAELEMENT') return 'dataelement'
  if (t === 'FIELD') return 'dataelement'
  return 'dataset'
}

function resolveGenerationLabel(gen: unknown): string | null {
  if (typeof gen === 'string' && gen.length > 0) {
    const stripped = gen.replace(/<[^>]*>/g, '').trim()
    if (stripped.length > 0) return stripped.length > 60 ? stripped.slice(0, 57) + '…' : stripped
  }
  if (gen && typeof gen === 'object') {
    const obj = gen as UnknownRecord
    const label = obj.name ?? obj.type ?? obj.label ?? obj.description
    if (typeof label === 'string' && label.length > 0) return label
  }
  return null
}

// ── ID normalisation ─────────────────────────────────────────────────

function normalizeEdge(ce: CanonicalEdge, uuidToId: Map<string, string>): CanonicalEdge {
  const fromId = uuidToId.get(ce.fromId) ?? ce.fromId
  const toId = uuidToId.get(ce.toId) ?? ce.toId
  if (fromId === ce.fromId && toId === ce.toId) return ce
  return { ...ce, fromId, toId, key: edgeKey(fromId, toId, ce.edgeKind) }
}

// ── Fetch helpers ────────────────────────────────────────────────────

async function fetchDetail(id: string, entityType: EntityType): Promise<unknown | null> {
  // Try the specified type first, then fall back to other types on 404
  const typesToTry = [entityType]
  if (entityType !== 'DATASET') typesToTry.push('DATASET')
  if (entityType !== 'DISTRIBUTION') typesToTry.push('DISTRIBUTION')
  if (entityType !== 'DATAELEMENT') typesToTry.push('DATAELEMENT')

  for (const tryType of typesToTry) {
    try {
      const argus = await getArgusClient()
      const url = `${aristotleMetadataPathPrefix}/${metadataTypePath(tryType)}/${encodeURIComponent(id)}`
      const res = await argus.get(url)
      if (!res.ok) continue  // Try next type
      const text = await res.text()
      if (!text) continue
      return JSON.parse(text) as unknown
    } catch {
      continue
    }
  }
  return null
}

/**
 * Paginate through ALL entities of a given type.
 * Uses standard DRF pagination: hit the endpoint, follow `next` URLs.
 * No custom page_size — let the API use its default.
 */
async function fetchAllEntityListing(
  entityTypePath: string,
): Promise<Array<{ id: string; uuid: string | null }>> {
  const all: Array<{ id: string; uuid: string | null }> = []

  try {
    const argus = await getArgusClient()

    let currentUrl: string | null = `${aristotleMetadataPathPrefix}/${entityTypePath}`

    for (let page = 1; currentUrl && page <= 100; page++) {
      console.log(`[lineage-api] Listing ${entityTypePath} page ${page}: GET ${currentUrl}`)
      const res = await argus.get(currentUrl)
      if (!res.ok) {
        console.error(`[lineage-api] ${entityTypePath} page ${page} returned ${res.status}`)
        break
      }
      const data: unknown = await res.json()

      const items: unknown[] = Array.isArray(data)
        ? data
        : (data && typeof data === 'object' && Array.isArray((data as UnknownRecord).results))
          ? (data as UnknownRecord).results as unknown[]
          : []

      console.log(`[lineage-api] ${entityTypePath} page ${page}: ${items.length} items`)

      if (items.length === 0) break

      for (const item of items) {
        if (!item || typeof item !== 'object') continue
        const obj = item as UnknownRecord
        const id = resolveRefId(obj.id) ?? resolveRefId(obj)
        if (!id) continue
        const uuid = typeof obj.uuid === 'string' ? obj.uuid : null
        all.push({ id, uuid })
      }

      // Follow DRF `next` URL for next page
      if (data && typeof data === 'object') {
        const nextField = (data as UnknownRecord).next
        if (typeof nextField === 'string' && nextField.length > 0) {
          // Convert absolute URL to relative path for argus.get()
          try {
            const parsed = new URL(nextField)
            currentUrl = parsed.pathname + parsed.search
          } catch {
            currentUrl = nextField
          }
        } else {
          currentUrl = null
        }
      } else {
        currentUrl = null
      }
    }
  } catch (err) {
    console.error(`[lineage-api] Error listing ${entityTypePath}:`, err)
  }

  console.log(`[lineage-api] ${entityTypePath} listing complete: ${all.length} items`)
  return all
}

// ── Node builders ────────────────────────────────────────────────────

function nodeFromDetail(id: string, raw: unknown, nodeType: EntityType): GraphNodeDto {
  const obj = (raw && typeof raw === 'object') ? raw as UnknownRecord : {}
  return {
    id,
    type: nodeType,
    name: String(obj.name ?? obj.short_name ?? obj.display_name ?? id),
    exists: true,
    owner: typeof obj.owner === 'string' ? obj.owner : null,
    platform: null,
  }
}

function stubNode(id: string, nodeType: EntityType, name: string): GraphNodeDto {
  return { id, type: nodeType, name, exists: true, owner: null, platform: null }
}

// ── CanonicalEdge → LineageEdgeDto conversion ────────────────────────

function toLineageEdgeDto(ce: CanonicalEdge): LineageEdgeDto {
  const audit = syntheticAudit()
  return {
    id: nextEdgeId(),
    layer: ce.layer,
    from: ce.fromId,
    to: ce.toId,
    edgeKind: ce.edgeKind,
    evidenceType: 'ARISTOTLE_METADATA',
    confidence: null,
    source: `aristotle:${ce.evidenceSourceField}`,
    evidenceRef: null,
    audit,
    lastUpdated: audit.lastUpdated,
    updatedBy: null,
    manualLocked: false,
  }
}

// ═══════════════════════════════════════════════════════════════════════
//  COLUMN LINEAGE → DISTRIBUTION-LEVEL EDGE EXTRACTION
// ═══════════════════════════════════════════════════════════════════════

function extractSourceDistributionIds(html: string): Set<string> {
  const ids = new Set<string>()
  if (!html || typeof html !== 'string') return ids
  const itemRegex = /\/item\/(\d+)\//g
  let match: RegExpExecArray | null
  while ((match = itemRegex.exec(html)) !== null) {
    ids.add(match[1])
  }
  return ids
}

// ═══════════════════════════════════════════════════════════════════════
//  RELATIONSHIP EXTRACTION
// ═══════════════════════════════════════════════════════════════════════

function normalizeDistributionGroups(raw: unknown): AristotleDatasetDistributionGroup[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw.filter(Boolean)
  if (typeof raw === 'object') return [raw as AristotleDatasetDistributionGroup]
  return []
}

function extractFromDataset(detail: AristotleDatasetDetail, entityId: string): ExtractionResult {
  const eid = String(entityId)
  const edges: CanonicalEdge[] = []
  const nodeHints: NodeHint[] = []
  const seenDistIds = new Set<string>()

  // ── STRUCTURAL: dataset → distributions (from top-level path set) ──
  if (Array.isArray(detail.datasetdistributionpath_set)) {
    for (const item of detail.datasetdistributionpath_set) {
      if (!item || typeof item !== 'object') continue
      const obj = item as UnknownRecord
      const targetId = resolveRefId(obj.distribution) ?? resolveRefId(obj.id)
      if (!targetId || targetId === eid || seenDistIds.has(targetId)) continue
      seenDistIds.add(targetId)
      const name = resolveRefName(obj.distribution, targetId)
      edges.push({
        key: edgeKey(eid, targetId, 'DATASET_TO_DISTRIBUTION'),
        fromId: eid, toId: targetId,
        fromType: 'DATASET', toType: 'DISTRIBUTION',
        edgeKind: 'DATASET_TO_DISTRIBUTION', layer: 'DATASET',
        evidenceSourceField: 'datasetdistributionpath_set',
        evidenceEntityId: eid,
        directionSemantics: 'HEURISTIC', traversable: false,
      })
      nodeHints.push({ id: targetId, type: 'DISTRIBUTION', name })
    }
  }

  // ── HEURISTIC: dataset→dataset within distribution groups ──────────
  const groups = normalizeDistributionGroups(detail.datasetdistributiongroup_set)
  for (const group of groups) {
    if (!group || typeof group !== 'object') continue
    const g = group as UnknownRecord

    if (Array.isArray(g.datasetdistributionpath_set)) {
      for (const item of g.datasetdistributionpath_set as unknown[]) {
        if (!item || typeof item !== 'object') continue
        const obj = item as UnknownRecord
        const targetId = resolveRefId(obj.distribution) ?? resolveRefId(obj.id)
        if (!targetId || targetId === eid || seenDistIds.has(targetId)) continue
        seenDistIds.add(targetId)
        const name = resolveRefName(obj.distribution, targetId)
        edges.push({
          key: edgeKey(eid, targetId, 'DATASET_TO_DISTRIBUTION'),
          fromId: eid, toId: targetId,
          fromType: 'DATASET', toType: 'DISTRIBUTION',
          edgeKind: 'DATASET_TO_DISTRIBUTION', layer: 'DATASET',
          evidenceSourceField: 'datasetdistributiongroup_set.datasetdistributionpath_set',
          evidenceEntityId: eid,
          directionSemantics: 'HEURISTIC', traversable: false,
        })
        nodeHints.push({ id: targetId, type: 'DISTRIBUTION', name })
      }
    }

    if (Array.isArray(g.datasetdatasetpath_set)) {
      for (const pathItem of g.datasetdatasetpath_set as unknown[]) {
        if (!pathItem || typeof pathItem !== 'object') continue
        const p = pathItem as UnknownRecord
        const targetId = resolveRefId(p.dataset) ?? resolveRefId(p.id)
        if (!targetId || targetId === eid) continue
        const name = resolveRefName(p.dataset, targetId)
        edges.push({
          key: edgeKey(eid, targetId, 'DATASET_TO_DATASET'),
          fromId: eid, toId: targetId,
          fromType: 'DATASET', toType: 'DATASET',
          edgeKind: 'DATASET_TO_DATASET', layer: 'DATASET',
          evidenceSourceField: 'datasetdistributiongroup_set.datasetdatasetpath_set',
          evidenceEntityId: eid,
          directionSemantics: 'HEURISTIC', traversable: true,
        })
        nodeHints.push({ id: targetId, type: 'DATASET', name })
      }
    }

    if (Array.isArray(g.datasetdistributiongroup_set)) {
      for (const nested of g.datasetdistributiongroup_set as unknown[]) {
        if (!nested || typeof nested !== 'object') continue
        const nestedResult = extractFromDataset({ ...detail, datasetdistributiongroup_set: [nested as AristotleDatasetDistributionGroup] }, entityId)
        edges.push(...nestedResult.edges)
        nodeHints.push(...nestedResult.nodeHints)
      }
    }
  }

  // ── CONFIRMED: provenance → upstream dataset lineage ───────────────
  if (Array.isArray(detail.provenance_set)) {
    for (const prov of detail.provenance_set) {
      if (!prov || typeof prov !== 'object') continue
      const provObj = prov as UnknownRecord
      const generationLabel = resolveGenerationLabel(provObj.generation)
      const kind = generationLabel ? `PROVENANCE:${generationLabel}` : 'PROVENANCE'
      const sources = Array.isArray(provObj.source_datasets) ? provObj.source_datasets : []
      for (const src of sources) {
        const srcId = resolveRefId(src)
        if (!srcId || srcId === eid) continue
        const name = resolveRefName(src, srcId)
        edges.push({
          key: edgeKey(srcId, eid, kind),
          fromId: srcId, toId: eid,
          fromType: 'DATASET', toType: 'DATASET',
          edgeKind: kind, layer: 'DATASET',
          evidenceSourceField: 'provenance_set.source_datasets',
          evidenceEntityId: eid,
          directionSemantics: 'CONFIRMED', traversable: true,
        })
        nodeHints.push({ id: srcId, type: 'DATASET', name })
      }

      // Also check source_distributions
      const srcDists = Array.isArray(provObj.source_distributions) ? provObj.source_distributions : []
      for (const src of srcDists) {
        const srcId = resolveRefId(src)
        if (!srcId || srcId === eid) continue
        const name = resolveRefName(src, srcId)
        edges.push({
          key: edgeKey(srcId, eid, 'DIST_PROVENANCE'),
          fromId: srcId, toId: eid,
          fromType: 'DISTRIBUTION', toType: 'DATASET',
          edgeKind: 'DIST_PROVENANCE', layer: 'DATASET',
          evidenceSourceField: 'provenance_set.source_distributions',
          evidenceEntityId: eid,
          directionSemantics: 'CONFIRMED', traversable: false,
        })
        nodeHints.push({ id: srcId, type: 'DISTRIBUTION', name })
      }
    }
  }

  return { edges, nodeHints }
}

/**
 * Extract edges from distribution detail:
 * - distributionprovenance_set → upstream lineage
 * - distributiondataelementpath_set specific_information → column-level cross-distribution flow
 */
function extractFromDistribution(detail: AristotleDistributionDetail, entityId: string): ExtractionResult {
  const eid = String(entityId)
  const edges: CanonicalEdge[] = []
  const nodeHints: NodeHint[] = []

  // ── Distribution provenance ────────────────────────────────────────
  const provSet = (detail as UnknownRecord).distributionprovenance_set ??
                  (detail as UnknownRecord).provenance_set
  if (Array.isArray(provSet)) {
    for (const prov of provSet) {
      if (!prov || typeof prov !== 'object') continue
      const provObj = prov as UnknownRecord
      const generationLabel = resolveGenerationLabel(provObj.generation)

      const srcDatasets = Array.isArray(provObj.source_datasets) ? provObj.source_datasets : []
      for (const src of srcDatasets) {
        const srcId = resolveRefId(src)
        if (!srcId || srcId === eid) continue
        const name = resolveRefName(src, srcId)
        const kind = generationLabel ? `PROVENANCE:${generationLabel}` : 'PROVENANCE'
        edges.push({
          key: edgeKey(srcId, eid, kind),
          fromId: srcId, toId: eid,
          fromType: 'DATASET', toType: 'DISTRIBUTION',
          edgeKind: kind, layer: 'DATASET',
          evidenceSourceField: 'distributionprovenance_set.source_datasets',
          evidenceEntityId: eid,
          directionSemantics: 'CONFIRMED', traversable: false,
        })
        nodeHints.push({ id: srcId, type: 'DATASET', name })
      }

      const srcDists = Array.isArray(provObj.source_distributions) ? provObj.source_distributions : []
      for (const src of srcDists) {
        const srcId = resolveRefId(src)
        if (!srcId || srcId === eid) continue
        const name = resolveRefName(src, srcId)
        const kind = generationLabel ? `DIST_PROVENANCE:${generationLabel}` : 'DIST_PROVENANCE'
        edges.push({
          key: edgeKey(srcId, eid, kind),
          fromId: srcId, toId: eid,
          fromType: 'DISTRIBUTION', toType: 'DISTRIBUTION',
          edgeKind: kind, layer: 'DISTRIBUTION',
          evidenceSourceField: 'distributionprovenance_set.source_distributions',
          evidenceEntityId: eid,
          directionSemantics: 'CONFIRMED', traversable: false,
        })
        nodeHints.push({ id: srcId, type: 'DISTRIBUTION', name })
      }
    }
  }

  // ── Column-level cross-distribution references ─────────────────────
  // PRIMARY: lineage_relationships[] — UUID strings pointing to source DDEPs
  // FALLBACK: HTML parsing from specific_information / lineage_details
  if (Array.isArray(detail.distributiondataelementpath_set)) {
    const seenSourceDists = new Set<string>()
    for (const dep of detail.distributiondataelementpath_set) {
      if (!dep || typeof dep !== 'object') continue
      const depObj = dep as UnknownRecord

      // ── PRIMARY: lineage_relationships (supports UUID strings, objects, mixed) ──
      const lineageRels = Array.isArray(depObj.lineage_relationships) ? depObj.lineage_relationships : []
      for (const rel of lineageRels) {
        // Handle all possible shapes:
        // 1. UUID string (confirmed real Aristotle API shape)
        // 2. Numeric ID
        // 3. Object with source_distribution/source fields (legacy/hypothetical)
        let srcId: string | null = null

        if (typeof rel === 'string' && rel.length > 0) {
          // Real API shape: UUID string — this is a DDEP UUID, not a distribution ID.
          // We note it as a COLUMN_FLOW hint; the BFF does full cross-dist resolution.
          // For the frontend graph we just need distribution-level edges, so we skip
          // pure DDEP UUIDs here (they don't directly give us a distribution ID).
          // The backend resolves these into field-to-field lineage.
          continue
        } else if (typeof rel === 'number') {
          srcId = String(rel)
        } else if (rel && typeof rel === 'object') {
          const relObj = rel as UnknownRecord
          srcId = resolveRefId(relObj.source_distribution) ?? resolveRefId(relObj.source) ?? resolveRefId(relObj.id)
        }

        if (!srcId || srcId === eid || seenSourceDists.has(srcId)) continue
        seenSourceDists.add(srcId)
        edges.push({
          key: edgeKey(srcId, eid, 'COLUMN_FLOW'),
          fromId: srcId, toId: eid,
          fromType: 'DISTRIBUTION', toType: 'DISTRIBUTION',
          edgeKind: 'COLUMN_FLOW', layer: 'DISTRIBUTION',
          evidenceSourceField: 'distributiondataelementpath_set.lineage_relationships',
          evidenceEntityId: eid,
          directionSemantics: 'CONFIRMED', traversable: false,
        })
        nodeHints.push({ id: srcId, type: 'DISTRIBUTION', name: srcId })
      }

      // ── FALLBACK: HTML parsing from specific_information and lineage_details ──
      const specHtml = typeof depObj.specific_information === 'string' ? depObj.specific_information : ''
      const detailHtml = typeof depObj.lineage_details === 'string' ? depObj.lineage_details : ''

      for (const html of [specHtml, detailHtml]) {
        if (!html) continue
        const sourceDistIds = extractSourceDistributionIds(html)
        for (const srcDistId of sourceDistIds) {
          if (srcDistId === eid || seenSourceDists.has(srcDistId)) continue
          seenSourceDists.add(srcDistId)
          edges.push({
            key: edgeKey(srcDistId, eid, 'COLUMN_FLOW'),
            fromId: srcDistId, toId: eid,
            fromType: 'DISTRIBUTION', toType: 'DISTRIBUTION',
            edgeKind: 'COLUMN_FLOW', layer: 'DISTRIBUTION',
            evidenceSourceField: 'distributiondataelementpath_set.specific_information/lineage_details',
            evidenceEntityId: eid,
            directionSemantics: 'CONFIRMED', traversable: false,
          })
          nodeHints.push({ id: srcDistId, type: 'DISTRIBUTION', name: srcDistId })
        }
      }
    }
  }

  return { edges, nodeHints }
}

function extractCanonicalEdges(detail: unknown, entityType: EntityType, entityId: string): ExtractionResult {
  if (!detail || typeof detail !== 'object') return { edges: [], nodeHints: [] }
  if (entityType === 'DATASET') return extractFromDataset(detail as AristotleDatasetDetail, entityId)
  if (entityType === 'DISTRIBUTION') return extractFromDistribution(detail as AristotleDistributionDetail, entityId)
  return { edges: [], nodeHints: [] }
}

// ═══════════════════════════════════════════════════════════════════════
//  PHASE 0: FULL DATASET PROVENANCE SCAN
// ═══════════════════════════════════════════════════════════════════════

interface ScanResult {
  edges: CanonicalEdge[]
  nodeDetails: Map<string, GraphNodeDto>
  nodeHints: Map<string, NodeHint>
  uuidToId: Map<string, string>
  idToUuid: Map<string, string>
  scannedIds: Set<string>
}

/**
 * Scan ALL datasets (paginated) for provenance to build complete
 * bidirectional relationships. Distributions are NOT bulk-scanned here —
 * they are fetched on-demand during BFS traversal to avoid flooding
 * the ArgusJS iframe channel.
 */
async function scanAllDatasetProvenance(
  excludeIds: Set<string>,
  warnings: Array<{ code: string; message: string }>,
): Promise<ScanResult> {
  const result: ScanResult = {
    edges: [],
    nodeDetails: new Map(),
    nodeHints: new Map(),
    uuidToId: new Map(),
    idToUuid: new Map(),
    scannedIds: new Set(),
  }

  // Fetch ALL dataset listings (paginated)
  const datasetListing = await fetchAllEntityListing('dataset')

  if (datasetListing.length === 0) return result

  // Build UUID→ID maps
  for (const item of datasetListing) {
    if (item.uuid) {
      result.uuidToId.set(item.uuid, item.id)
      result.idToUuid.set(item.id, item.uuid)
    }
  }

  // Fetch detail for ALL datasets in controlled batches
  const candidates = datasetListing.filter(item => !excludeIds.has(item.id))

  for (let i = 0; i < candidates.length; i += FETCH_BATCH_SIZE) {
    const batch = candidates.slice(i, i + FETCH_BATCH_SIZE)
    await Promise.all(batch.map(async ({ id }) => {
      const detail = await fetchDetail(id, 'DATASET')
      if (!detail || typeof detail !== 'object') return

      const obj = detail as UnknownRecord
      const numId = String(obj.id ?? id)
      const uuid = typeof obj.uuid === 'string' ? obj.uuid : null

      if (uuid) {
        result.uuidToId.set(uuid, numId)
        result.idToUuid.set(numId, uuid)
      }

      result.nodeDetails.set(numId, nodeFromDetail(numId, detail, 'DATASET'))
      result.scannedIds.add(numId)

      const { edges, nodeHints } = extractCanonicalEdges(detail, 'DATASET', numId)
      result.edges.push(...edges)
      for (const h of nodeHints) {
        if (!result.nodeHints.has(h.id)) result.nodeHints.set(h.id, h)
      }
    }))
  }

  warnings.push({
    code: 'ARISTOTLE_DATASET_SCAN_COMPLETE',
    message: `Dataset provenance scan: ${candidates.length} datasets scanned. ${result.edges.length} edges discovered.`,
  })

  return result
}

// ═══════════════════════════════════════════════════════════════════════
//  PHASE 2: DIRECTION FILTER
// ═══════════════════════════════════════════════════════════════════════

function filterEdgesByDirection(
  edges: CanonicalEdge[],
  centerId: string,
  direction: LineageDirection,
): CanonicalEdge[] {
  if (edges.length === 0) return []

  const fwd = new Map<string, CanonicalEdge[]>()
  const rev = new Map<string, CanonicalEdge[]>()
  for (const e of edges) {
    let f = fwd.get(e.fromId)
    if (!f) { f = []; fwd.set(e.fromId, f) }
    f.push(e)
    let r = rev.get(e.toId)
    if (!r) { r = []; rev.set(e.toId, r) }
    r.push(e)
  }

  const included = new Set<CanonicalEdge>()
  const visited = new Set<string>()
  const queue: string[] = [centerId]

  while (queue.length > 0) {
    const id = queue.shift()!
    if (visited.has(id)) continue
    visited.add(id)

    const reachable: CanonicalEdge[] = []
    if (direction === 'DOWNSTREAM' || direction === 'BOTH') {
      for (const e of fwd.get(id) ?? []) reachable.push(e)
    }
    if (direction === 'UPSTREAM' || direction === 'BOTH') {
      for (const e of rev.get(id) ?? []) reachable.push(e)
    }

    for (const e of reachable) {
      included.add(e)
      const next = e.fromId === id ? e.toId : e.fromId
      if (!visited.has(next)) queue.push(next)
    }
  }

  return [...included]
}

// ═══════════════════════════════════════════════════════════════════════
//  PUBLIC: THREE-PHASE GRAPH BUILDER
// ═══════════════════════════════════════════════════════════════════════

export async function fetchLineageGraphAristotle(params: {
  center: string
  direction: LineageDirection
  degree: LineageDegreeParam
  layer?: LineageLayer
}): Promise<LineageGraphResponse> {
  const { center, direction, degree, layer = 'DATASET' } = params
  const maxHops = degreeToNum(degree)

  const edgeStore = new Map<string, CanonicalEdge>()
  const nodeMap = new Map<string, GraphNodeDto>()
  const hintMap = new Map<string, NodeHint>()
  const visited = new Set<string>()
  const warnings: Array<{ code: string; message: string }> = []

  const uuidToId = new Map<string, string>()
  const idToUuid = new Map<string, string>()
  const scannedIds = new Set<string>()

  // ── Phase 0: full dataset provenance scan ──────────────────────────

  if (layer === 'DATASET' || layer === 'DISTRIBUTION') {
    const scan = await scanAllDatasetProvenance(new Set(), warnings)

    for (const [k, v] of scan.uuidToId) uuidToId.set(k, v)
    for (const [k, v] of scan.idToUuid) idToUuid.set(k, v)
    for (const id of scan.scannedIds) scannedIds.add(id)

    for (const ce of scan.edges) {
      const norm = normalizeEdge(ce, uuidToId)
      if (!edgeStore.has(norm.key)) edgeStore.set(norm.key, norm)
    }

    for (const [id, node] of scan.nodeDetails) nodeMap.set(id, node)
    for (const [id, hint] of scan.nodeHints) {
      if (!hintMap.has(id)) hintMap.set(id, hint)
    }
  }

  // ── Phase 1: BFS collection from center ────────────────────────────
  // This fetches distributions and other entities on-demand as the BFS
  // encounters them through edges discovered in Phase 0.

  const centerType: EntityType = layer === 'DISTRIBUTION' ? 'DISTRIBUTION' : 'DATASET'
  let frontier: Array<{ id: string; type: EntityType }> = [{ id: center, type: centerType }]

  for (let hop = 0; hop <= maxHops && frontier.length > 0; hop++) {
    const unvisited = frontier.filter(f => !visited.has(f.id))

    // Process in batches to avoid overwhelming the API
    for (let i = 0; i < unvisited.length; i += FETCH_BATCH_SIZE) {
      const batch = unvisited.slice(i, i + FETCH_BATCH_SIZE)

      await Promise.all(batch.map(async ({ id, type }) => {
        visited.add(id)

        const knownUuid = idToUuid.get(id)
        if (knownUuid) visited.add(knownUuid)

        // Skip if already scanned in Phase 0
        if (scannedIds.has(id)) return

        const detail = await fetchDetail(id, type)
        if (!detail) {
          if (id === center) {
            warnings.push({
              code: 'ARISTOTLE_CENTER_NOT_FOUND',
              message: `Center entity ${id} not found via ${metadataTypePath(type)} endpoint`,
            })
          }
          return
        }

        const obj = detail as UnknownRecord
        const detailUuid = typeof obj.uuid === 'string' ? obj.uuid : null
        if (detailUuid) {
          uuidToId.set(detailUuid, id)
          idToUuid.set(id, detailUuid)
          visited.add(detailUuid)
        }

        nodeMap.set(id, nodeFromDetail(id, detail, type))
        const { edges, nodeHints } = extractCanonicalEdges(detail, type, id)

        for (const ce of edges) {
          const norm = normalizeEdge(ce, uuidToId)
          if (!edgeStore.has(norm.key)) edgeStore.set(norm.key, norm)
        }
        for (const hint of nodeHints) {
          if (!hintMap.has(hint.id)) hintMap.set(hint.id, hint)
        }
      }))
    }

    if (hop < maxHops) {
      const nextIds = new Set<string>()
      const nextFrontier: Array<{ id: string; type: EntityType }> = []
      for (const ce of edgeStore.values()) {
        if (!ce.traversable) continue
        const pairs: Array<[string, string, EntityType]> = [
          [ce.fromId, ce.toId, ce.toType],
          [ce.toId, ce.fromId, ce.fromType],
        ]
        for (const [thisEnd, otherEnd, otherType] of pairs) {
          if (!visited.has(thisEnd)) continue
          const canonicalOther = uuidToId.get(otherEnd) ?? otherEnd
          if (visited.has(canonicalOther) || visited.has(otherEnd)) continue
          if (nextIds.has(canonicalOther)) continue
          nextIds.add(canonicalOther)
          nextFrontier.push({ id: canonicalOther, type: otherType })
        }
      }
      frontier = nextFrontier
    } else {
      frontier = []
    }
  }

  // Stub nodes for entities referenced but never fetched
  for (const [id, hint] of hintMap) {
    if (!nodeMap.has(id)) {
      nodeMap.set(id, stubNode(id, hint.type, hint.name))
    }
  }

  // ── Phase 2: direction-filtered subgraph ───────────────────────────

  const allEdges = [...edgeStore.values()]
  const filteredEdges = filterEdgesByDirection(allEdges, center, direction)

  const includedNodeIds = new Set<string>([center])
  for (const ce of filteredEdges) {
    includedNodeIds.add(ce.fromId)
    includedNodeIds.add(ce.toId)
  }

  return {
    center,
    direction,
    degree: maxHops,
    layer,
    nodes: [...nodeMap.values()].filter(n => includedNodeIds.has(n.id)),
    edges: filteredEdges.map(toLineageEdgeDto),
    cursors: { upstream: null, downstream: null },
    hasMore: { upstream: false, downstream: false },
    warnings,
  }
}

// ═══════════════════════════════════════════════════════════════════════
//  PUBLIC: ARISTOTLE-NATIVE IMPACT ANALYSIS
// ═══════════════════════════════════════════════════════════════════════

export async function fetchImpactAnalysisAristotle(params: {
  center: string
  direction: 'UPSTREAM' | 'DOWNSTREAM'
  degree: LineageDegreeParam
  mode?: string
  page?: number
  pageSize?: number
}): Promise<import('@/types/lineage').ImpactAnalysisResponse> {
  const graph = await fetchLineageGraphAristotle({
    center: params.center,
    direction: params.direction,
    degree: params.degree,
    layer: 'DATASET',
  })

  const hopMap = new Map<string, number>()
  hopMap.set(params.center, 0)

  const fwd = new Map<string, Array<{ toId: string; edgeKind: string }>>()
  const rev = new Map<string, Array<{ fromId: string; edgeKind: string }>>()

  for (const edge of graph.edges) {
    let f = fwd.get(edge.from)
    if (!f) { f = []; fwd.set(edge.from, f) }
    f.push({ toId: edge.to, edgeKind: edge.edgeKind })
    let r = rev.get(edge.to)
    if (!r) { r = []; rev.set(edge.to, r) }
    r.push({ fromId: edge.from, edgeKind: edge.edgeKind })
  }

  const pathMap = new Map<string, string>()
  pathMap.set(params.center, '(center)')

  const visited = new Set<string>([params.center])
  let frontier = [params.center]

  for (let hop = 1; frontier.length > 0; hop++) {
    const nextFrontier: string[] = []
    for (const id of frontier) {
      const neighbors = params.direction === 'DOWNSTREAM'
        ? (fwd.get(id) ?? [])
        : (rev.get(id) ?? []).map(r => ({ toId: r.fromId, edgeKind: r.edgeKind }))

      for (const { toId, edgeKind } of neighbors) {
        if (visited.has(toId)) continue
        visited.add(toId)
        hopMap.set(toId, hop)

        const parentNode = graph.nodes.find(n => n.id === id)
        const parentName = parentNode?.name ?? id
        const edgeLabel = edgeKind.startsWith('PROVENANCE') ? 'provenance'
          : edgeKind.startsWith('DIST_PROVENANCE') ? 'dist provenance'
          : edgeKind === 'COLUMN_FLOW' ? 'column flow'
          : edgeKind.replace(/_/g, ' ').toLowerCase()
        pathMap.set(toId, `${parentName} → [${edgeLabel}] → `)

        nextFrontier.push(toId)
      }
    }
    frontier = nextFrontier
  }

  const rows: import('@/types/lineage').ImpactRowDto[] = []
  for (const node of graph.nodes) {
    if (node.id === params.center) continue
    const hop = hopMap.get(node.id)
    if (hop == null) continue

    rows.push({
      entity: {
        id: node.id,
        type: (node.type as import('@/types/entity').EntityType) ?? 'DATASET',
        name: node.name,
        exists: node.exists,
        owner: node.owner ?? null,
        platform: node.platform ?? null,
      },
      hop,
      pathSummary: (pathMap.get(node.id) ?? '') + node.name,
    })
  }

  rows.sort((a, b) => a.hop - b.hop || a.entity.name.localeCompare(b.entity.name))

  return {
    center: params.center,
    direction: params.direction,
    degree: degreeToNum(params.degree),
    mode: (params.mode as 'exact' | 'fast') ?? 'exact',
    total: rows.length,
    page: 1,
    pageSize: rows.length,
    rows,
    warnings: graph.warnings,
  }
}

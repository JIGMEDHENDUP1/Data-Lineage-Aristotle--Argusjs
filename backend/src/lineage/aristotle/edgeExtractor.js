/**
 * Extracts normalized lineage edges and entity hints from Aristotle
 * dataset and distribution detail responses.
 *
 * Edge direction follows the convention: from = upstream, to = downstream.
 * Data flows from → to.
 *
 * PDF mapping contract (Deep Mapping of Aristotle "Create Metadata" Forms to API v4):
 *
 *   Dataset lineage:
 *     provenance_set[*].source_datasets        → CONFIRMED upstream dataset edges (UUID links)
 *     provenance_set[*].source_distributions   → CONFIRMED upstream distribution→dataset edges
 *     datasetdistributiongroup_set (single obj or array)
 *       .datasetdistributionpath_set[*]         → HEURISTIC DATASET_TO_DISTRIBUTION (containment)
 *       .datasetdatasetpath_set[*]              → HEURISTIC DATASET_TO_DATASET
 *       .datasetdistributiongroup_set[*]        → recursively nested groups
 *
 *   Distribution lineage:
 *     distributionprovenance_set[*].source_distributions → CONFIRMED DIST_TO_DIST (distribution-level)
 *     distributionprovenance_set[*].source_datasets      → CONFIRMED DATASET_TO_DIST (distribution-level)
 *     distributiondataelementpath_set[*]
 *       .specific_information (HTML) → parse for source distribution IDs (COLUMN_FLOW fallback)
 *       .lineage_details (HTML)      → also parse for source distribution IDs (COLUMN_FLOW fallback)
 *       .lineage_relationships[]     → structured source DDEP UUIDs (primary COLUMN_LINEAGE)
 *
 *   IMPORTANT: lineage_relationships entries are UUID strings pointing to source
 *   DistributionDataElementPath entries, NOT rich objects. The real API shape is:
 *     { "id": "<uuid>", "logical_path": "...", "lineage_relationships": ["<uuid>", "<uuid>"] }
 *
 *   Field definitions:
 *     distributiondataelementpath_set[*]
 *       .logical_path         → preferred column name (path in the physical file)
 *       .order                → column sort order
 *       .data_element         → often numeric PK (per PDF)
 *       .physical_data_type   → nullable physical type
 *       .specific_information → HTML lineage table (source dist → source field → transform)
 *       .lineage_details      → HTML lineage notes / derivation detail
 */

/**
 * @param {string} fromId
 * @param {string} toId
 * @param {string} edgeKind
 */
function edgeKey(fromId, toId, edgeKind) {
  return `${fromId}::${toId}::${edgeKind}`
}

/**
 * Resolve an entity reference that may be a bare numeric/string ID or { id, name, … } object.
 * Per PDF: top-level concept FKs are UUID strings; sub-component serializers use integer PKs.
 * @param {unknown} ref
 * @returns {string | null}
 */
export function resolveRefId(ref) {
  if (ref == null) return null
  if (typeof ref === 'number') return String(ref)
  if (typeof ref === 'string' && ref.length > 0) return ref
  if (typeof ref === 'object' && 'id' in ref) {
    const id = ref.id
    if (typeof id === 'number') return String(id)
    if (typeof id === 'string' && id.length > 0) return id
  }
  return null
}

/**
 * @param {unknown} ref
 * @param {string} fallback
 * @returns {string}
 */
export function resolveRefName(ref, fallback) {
  if (ref != null && typeof ref === 'object') {
    const name = ref.name ?? ref.display_name ?? ref.title
    if (typeof name === 'string' && name.length > 0) return name
  }
  return fallback
}

/**
 * @param {unknown} gen
 * @returns {string | null}
 */
function resolveGenerationLabel(gen) {
  if (typeof gen === 'string' && gen.length > 0) {
    const stripped = gen.replace(/<[^>]*>/g, '').trim()
    if (stripped.length > 0) return stripped.length > 60 ? stripped.slice(0, 57) + '…' : stripped
  }
  if (gen && typeof gen === 'object') {
    const label = gen.name ?? gen.type ?? gen.label ?? gen.description
    if (typeof label === 'string' && label.length > 0) return label
  }
  return null
}

/**
 * Normalize datasetdistributiongroup_set.
 * Per the PDF it is a "structured list/tree" — the real Aristotle API may return a single object or array.
 * @param {unknown} raw
 * @returns {Array<Record<string, unknown>>}
 */
function normalizeDistributionGroups(raw) {
  if (!raw) return []
  if (Array.isArray(raw)) return raw.filter(Boolean)
  if (typeof raw === 'object') return [raw]
  return []
}

/**
 * Extract source distribution numeric IDs from an HTML string.
 * Per PDF: specific_information and lineage_details may contain HTML with /item/<id>/ links.
 * @param {string} html
 * @returns {Set<string>}
 */
function extractSourceDistributionIds(html) {
  const ids = new Set()
  if (!html || typeof html !== 'string') return ids
  const regex = /\/item\/(\d+)\//g
  let match
  while ((match = regex.exec(html)) !== null) {
    ids.add(match[1])
  }
  return ids
}

/**
 * Collect source distribution IDs from all lineage-bearing HTML fields on a DDEP entry.
 * Per PDF: both specific_information AND lineage_details may carry lineage HTML.
 * @param {Record<string, unknown>} dep — a distributiondataelementpath_set entry
 * @returns {Set<string>}
 */
function extractSourceIdsFromDep(dep) {
  const ids = new Set()
  if (typeof dep.specific_information === 'string') {
    for (const id of extractSourceDistributionIds(dep.specific_information)) ids.add(id)
  }
  if (typeof dep.lineage_details === 'string') {
    for (const id of extractSourceDistributionIds(dep.lineage_details)) ids.add(id)
  }
  return ids
}

/**
 * Check if a string looks like a UUID (v4 or similar).
 * @param {string} s
 * @returns {boolean}
 */
function isUuidLike(s) {
  return typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
}

/**
 * @typedef {Object} CanonicalEdge
 * @property {string} key
 * @property {string} fromId
 * @property {string} toId
 * @property {string} fromType
 * @property {string} toType
 * @property {string} edgeKind
 * @property {string} layer — 'DATASET', 'DISTRIBUTION', or 'COLUMN'
 * @property {string} evidenceSourceField
 * @property {string} evidenceEntityId
 * @property {'CONFIRMED' | 'HEURISTIC'} directionSemantics
 * @property {boolean} traversable — whether BFS should follow this edge
 */

/**
 * @typedef {Object} NodeHint
 * @property {string} id
 * @property {string} type
 * @property {string} name
 */

/**
 * @typedef {Object} ExtractionResult
 * @property {CanonicalEdge[]} edges
 * @property {NodeHint[]} nodeHints
 */

/**
 * @typedef {Object} ColumnLineageEntry
 * @property {string} targetPathId — UUID of the target DDEP entry
 * @property {string} targetLogicalPath — display name of target column
 * @property {string} targetDistributionId — numeric ID of the distribution owning the target column
 * @property {string|null} targetDataElementId — DE ID if available
 * @property {string} sourcePathId — UUID of the source DDEP entry (from lineage_relationships)
 * @property {string|null} sourceLogicalPath — resolved display name of source column (null until resolved)
 * @property {string|null} sourceDistributionId — resolved numeric ID of distribution owning source column
 * @property {string|null} sourceDataElementId — resolved DE ID of source column
 */

/**
 * Recursively process a single distribution group.
 * Per PDF: "Groups contain dataset and distribution 'path' sublists"
 * @param {Record<string, unknown>} group
 * @param {string} eid — the owning dataset ID
 * @param {Set<string>} seenDistIds — deduplication across groups
 * @returns {ExtractionResult}
 */
function extractEdgesFromGroup(group, eid, seenDistIds) {
  /** @type {CanonicalEdge[]} */
  const edges = []
  /** @type {NodeHint[]} */
  const nodeHints = []
  if (!group || typeof group !== 'object') return { edges, nodeHints }

  // Distribution paths within this group → containment edges
  if (Array.isArray(group.datasetdistributionpath_set)) {
    for (const item of group.datasetdistributionpath_set) {
      if (!item || typeof item !== 'object') continue
      const targetId = resolveRefId(item.distribution) ?? resolveRefId(item.id)
      if (!targetId || targetId === eid || seenDistIds.has(targetId)) continue
      seenDistIds.add(targetId)
      edges.push({
        key: edgeKey(eid, targetId, 'DATASET_TO_DISTRIBUTION'),
        fromId: eid, toId: targetId,
        fromType: 'DATASET', toType: 'DISTRIBUTION',
        edgeKind: 'DATASET_TO_DISTRIBUTION', layer: 'DATASET',
        evidenceSourceField: 'datasetdistributiongroup_set.datasetdistributionpath_set',
        evidenceEntityId: eid,
        directionSemantics: 'HEURISTIC',
        traversable: false, // distributions are structural children, not BFS lineage hops
      })
      nodeHints.push({
        id: targetId,
        type: 'DISTRIBUTION',
        name: resolveRefName(item.distribution, targetId),
      })
    }
  }

  // Dataset-to-dataset paths within the group
  if (Array.isArray(group.datasetdatasetpath_set)) {
    for (const p of group.datasetdatasetpath_set) {
      if (!p || typeof p !== 'object') continue
      const targetId = resolveRefId(p.dataset) ?? resolveRefId(p.id)
      if (!targetId || targetId === eid) continue
      edges.push({
        key: edgeKey(eid, targetId, 'DATASET_TO_DATASET'),
        fromId: eid, toId: targetId,
        fromType: 'DATASET', toType: 'DATASET',
        edgeKind: 'DATASET_TO_DATASET', layer: 'DATASET',
        evidenceSourceField: 'datasetdistributiongroup_set.datasetdatasetpath_set',
        evidenceEntityId: eid,
        directionSemantics: 'HEURISTIC', traversable: true,
      })
      nodeHints.push({ id: targetId, type: 'DATASET', name: resolveRefName(p.dataset, targetId) })
    }
  }

  // Recursively process nested groups
  if (Array.isArray(group.datasetdistributiongroup_set)) {
    for (const nested of group.datasetdistributiongroup_set) {
      const sub = extractEdgesFromGroup(nested, eid, seenDistIds)
      edges.push(...sub.edges)
      nodeHints.push(...sub.nodeHints)
    }
  }

  return { edges, nodeHints }
}

/**
 * Extract edges from a dataset detail response.
 *
 * Per PDF:
 *   provenance_set[*].source_datasets       → upstream dataset UUIDs (CONFIRMED)
 *   provenance_set[*].source_distributions  → upstream distribution UUIDs (CONFIRMED)
 *   datasetdistributiongroup_set            → structural containment tree (HEURISTIC)
 *
 * @param {Record<string, unknown>} detail
 * @param {string} entityId
 * @returns {ExtractionResult}
 */
export function extractFromDataset(detail, entityId) {
  const eid = String(entityId)
  /** @type {CanonicalEdge[]} */
  const edges = []
  /** @type {NodeHint[]} */
  const nodeHints = []
  const seenDistIds = new Set()

  // Top-level datasetdistributionpath_set (some API shapes expose paths at top level)
  if (Array.isArray(detail.datasetdistributionpath_set)) {
    for (const item of detail.datasetdistributionpath_set) {
      if (!item || typeof item !== 'object') continue
      const targetId = resolveRefId(item.distribution) ?? resolveRefId(item.id)
      if (!targetId || targetId === eid || seenDistIds.has(targetId)) continue
      seenDistIds.add(targetId)
      edges.push({
        key: edgeKey(eid, targetId, 'DATASET_TO_DISTRIBUTION'),
        fromId: eid, toId: targetId,
        fromType: 'DATASET', toType: 'DISTRIBUTION',
        edgeKind: 'DATASET_TO_DISTRIBUTION', layer: 'DATASET',
        evidenceSourceField: 'datasetdistributionpath_set',
        evidenceEntityId: eid,
        directionSemantics: 'HEURISTIC', traversable: false,
      })
      nodeHints.push({ id: targetId, type: 'DISTRIBUTION', name: resolveRefName(item.distribution, targetId) })
    }
  }

  // Grouped containment tree
  const groups = normalizeDistributionGroups(detail.datasetdistributiongroup_set)
  for (const group of groups) {
    const sub = extractEdgesFromGroup(group, eid, seenDistIds)
    edges.push(...sub.edges)
    nodeHints.push(...sub.nodeHints)
  }

  // Confirmed provenance lineage
  if (Array.isArray(detail.provenance_set)) {
    for (const prov of detail.provenance_set) {
      if (!prov || typeof prov !== 'object') continue
      const generationLabel = resolveGenerationLabel(prov.generation)
      const kind = generationLabel ? `PROVENANCE:${generationLabel}` : 'PROVENANCE'

      // source_datasets → UUID strings per PDF; the provider's uuidToId map normalises these
      const sources = Array.isArray(prov.source_datasets) ? prov.source_datasets : []
      for (const src of sources) {
        const srcId = resolveRefId(src)
        if (!srcId || srcId === eid) continue
        edges.push({
          key: edgeKey(srcId, eid, kind),
          fromId: srcId, toId: eid,
          fromType: 'DATASET', toType: 'DATASET',
          edgeKind: kind, layer: 'DATASET',
          evidenceSourceField: 'provenance_set.source_datasets',
          evidenceEntityId: eid,
          directionSemantics: 'CONFIRMED', traversable: true,
        })
        nodeHints.push({ id: srcId, type: 'DATASET', name: resolveRefName(src, srcId) })
      }

      // source_distributions in dataset provenance (cross-layer)
      const srcDists = Array.isArray(prov.source_distributions) ? prov.source_distributions : []
      for (const src of srcDists) {
        const srcId = resolveRefId(src)
        if (!srcId || srcId === eid) continue
        edges.push({
          key: edgeKey(srcId, eid, 'DIST_PROVENANCE'),
          fromId: srcId, toId: eid,
          fromType: 'DISTRIBUTION', toType: 'DATASET',
          edgeKind: 'DIST_PROVENANCE', layer: 'DATASET',
          evidenceSourceField: 'provenance_set.source_distributions',
          evidenceEntityId: eid,
          directionSemantics: 'CONFIRMED', traversable: false,
        })
        nodeHints.push({ id: srcId, type: 'DISTRIBUTION', name: resolveRefName(src, srcId) })
      }
    }
  }

  return { edges, nodeHints }
}

/**
 * Build a UUID→DDEP map from a distribution's DDEP entries.
 * This allows resolving lineage_relationships UUIDs to their source path metadata.
 * @param {Array<Record<string, unknown>>} ddepArray
 * @returns {Map<string, Record<string, unknown>>}
 */
function buildDdepUuidMap(ddepArray) {
  const map = new Map()
  if (!Array.isArray(ddepArray)) return map
  for (const dep of ddepArray) {
    if (!dep || typeof dep !== 'object') continue
    // The 'id' field of a DDEP entry is its UUID
    const uuid = typeof dep.id === 'string' ? dep.id : null
    if (uuid && isUuidLike(uuid)) {
      map.set(uuid, dep)
    }
  }
  return map
}

/**
 * Extract edges from a distribution detail response.
 *
 * DISTRIBUTION-LEVEL lineage (from distributionprovenance_set):
 *   distributionprovenance_set[*].source_distributions → CONFIRMED dist-to-dist
 *   distributionprovenance_set[*].source_datasets      → CONFIRMED dataset-to-dist
 *
 * COLUMN-LEVEL lineage (from distributiondataelementpath_set):
 *   distributiondataelementpath_set[*].lineage_relationships[] → PRIMARY: source DDEP UUIDs
 *   distributiondataelementpath_set[*].specific_information/lineage_details → FALLBACK: HTML parsing
 *
 * The column-level lineage uses COLUMN_FLOW edges at the DISTRIBUTION layer for
 * graph traversal, and also produces structured columnLineage metadata for the
 * detail panel to render field-to-field mappings.
 *
 * @param {Record<string, unknown>} detail
 * @param {string} entityId
 * @returns {{ edges: CanonicalEdge[], nodeHints: NodeHint[], columnLineage: ColumnLineageEntry[] }}
 */
export function extractFromDistribution(detail, entityId) {
  const eid = String(entityId)
  /** @type {CanonicalEdge[]} */
  const edges = []
  /** @type {NodeHint[]} */
  const nodeHints = []
  /** @type {ColumnLineageEntry[]} */
  const columnLineage = []

  // ── Distribution provenance (distribution-level only) ──────────────
  // Uses distributionprovenance_set, NOT distributiondataelementpath_set
  const provSet = detail.distributionprovenance_set ?? detail.provenance_set
  if (Array.isArray(provSet)) {
    for (const prov of provSet) {
      if (!prov || typeof prov !== 'object') continue
      const generationLabel = resolveGenerationLabel(prov.generation)

      const srcDatasets = Array.isArray(prov.source_datasets) ? prov.source_datasets : []
      for (const src of srcDatasets) {
        const srcId = resolveRefId(src)
        if (!srcId || srcId === eid) continue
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
        nodeHints.push({ id: srcId, type: 'DATASET', name: resolveRefName(src, srcId) })
      }

      const srcDists = Array.isArray(prov.source_distributions) ? prov.source_distributions : []
      for (const src of srcDists) {
        const srcId = resolveRefId(src)
        if (!srcId || srcId === eid) continue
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
        nodeHints.push({ id: srcId, type: 'DISTRIBUTION', name: resolveRefName(src, srcId) })
      }
    }
  }

  // ── Column-level lineage from distributiondataelementpath_set ──────
  // PRIMARY: lineage_relationships (UUID strings pointing to source DDEPs)
  // FALLBACK: HTML parsing from specific_information / lineage_details
  if (Array.isArray(detail.distributiondataelementpath_set)) {
    // Build a local UUID→DDEP map for resolving lineage_relationships within
    // the SAME distribution (some source paths may be in other distributions
    // and need cross-distribution resolution done later by the provider)
    const localDdepMap = buildDdepUuidMap(detail.distributiondataelementpath_set)

    const seenSourceDists = new Set()

    for (const dep of detail.distributiondataelementpath_set) {
      if (!dep || typeof dep !== 'object') continue

      const targetPathId = typeof dep.id === 'string' ? dep.id : null
      const targetLogicalPath = typeof dep.logical_path === 'string' && dep.logical_path.trim()
        ? dep.logical_path.trim() : null
      const targetDeId = resolveRefId(dep.data_element)

      // ── PRIMARY: structured lineage_relationships (UUID array) ────
      const lineageRels = Array.isArray(dep.lineage_relationships) ? dep.lineage_relationships : []
      for (const rel of lineageRels) {
        // Handle all possible shapes:
        // 1. UUID string (confirmed real API shape)
        // 2. Object with source_distribution/source fields (legacy/hypothetical)
        // 3. Mixed/unknown

        let sourcePathUuid = null

        if (typeof rel === 'string' && rel.length > 0) {
          // Real API shape: UUID string pointing to a source DDEP
          sourcePathUuid = rel
        } else if (typeof rel === 'number') {
          // Numeric ID (unlikely but handle safely)
          sourcePathUuid = String(rel)
        } else if (rel && typeof rel === 'object') {
          // Legacy object shape: try to extract useful info
          const srcId = resolveRefId(rel.source_distribution) ?? resolveRefId(rel.source) ?? resolveRefId(rel.id)
          if (srcId && srcId !== eid && !seenSourceDists.has(srcId)) {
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
          continue
        } else {
          continue
        }

        // For UUID strings: record as a column lineage entry for later resolution
        if (sourcePathUuid) {
          // Check if the source DDEP is in the same distribution (local resolution)
          const localSource = localDdepMap.get(sourcePathUuid)

          columnLineage.push({
            targetPathId: targetPathId ?? '',
            targetLogicalPath: targetLogicalPath ?? `column_${dep.order ?? '?'}`,
            targetDistributionId: eid,
            targetDataElementId: targetDeId,
            sourcePathId: sourcePathUuid,
            // If in same distribution, resolve immediately; otherwise null (resolved later)
            sourceLogicalPath: localSource
              ? (typeof localSource.logical_path === 'string' && localSource.logical_path.trim()
                ? localSource.logical_path.trim() : null)
              : null,
            sourceDistributionId: localSource ? eid : null,
            sourceDataElementId: localSource ? resolveRefId(localSource.data_element) : null,
          })
        }
      }

      // ── FALLBACK: Parse specific_information AND lineage_details HTML ──
      // Only used for distribution-level COLUMN_FLOW edges (not field-to-field)
      for (const srcDistId of extractSourceIdsFromDep(dep)) {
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

  return { edges, nodeHints, columnLineage }
}

/**
 * Extract field definitions from a distribution detail.
 *
 * Per PDF (Distribution → Components tab → structure / paths):
 *   distributiondataelementpath_set[*]:
 *     logical_path         → preferred display name for the column/field
 *     order                → sort order (integer)
 *     data_element         → often numeric ID (per PDF: "often numeric ID in this component serializer")
 *     physical_data_type   → nullable physical type reference
 *     specific_information → HTML table: Source Distribution / Source DE / Generation
 *     lineage_details      → HTML: additional lineage derivation notes
 *     lineage_relationships → array of source DDEP UUIDs (primary structured lineage)
 *
 * Column name resolution priority:
 *   1. logical_path (explicit path in the distribution schema)
 *   2. data_element.name (resolved DE name when the API returns a nested object)
 *   3. "DE:<id>" (when we only have the DE numeric ID)
 *   4. "column_<order|index>" (last-resort fallback)
 *
 * @param {Record<string, unknown>} detail — distribution detail response
 * @param {string} distributionId
 * @returns {import('../../types.js').FieldDef[]}
 */
export function extractDistributionFields(detail, distributionId) {
  const paths = detail.distributiondataelementpath_set
  if (!Array.isArray(paths)) return []

  /** @type {import('../../types.js').FieldDef[]} */
  const result = []

  for (const item of paths) {
    if (!item || typeof item !== 'object') continue

    const logicalPath = typeof item.logical_path === 'string' && item.logical_path.trim()
      ? item.logical_path.trim()
      : null

    // physical_data_type may be a nested object or bare string
    let physicalType = null
    if (typeof item.physical_data_type_name === 'string') {
      physicalType = item.physical_data_type_name
    } else if (item.physical_data_type && typeof item.physical_data_type === 'object') {
      physicalType = typeof item.physical_data_type.name === 'string'
        ? item.physical_data_type.name : null
    }

    const deId = resolveRefId(item.data_element)
    const deName = resolveRefName(item.data_element, '')
    const order = typeof item.order === 'number' ? item.order : null

    const specificInformation = typeof item.specific_information === 'string' && item.specific_information.trim()
      ? item.specific_information : null

    const lineageDetails = typeof item.lineage_details === 'string' && item.lineage_details.trim()
      ? item.lineage_details : null

    // Preserve raw lineage_relationships UUIDs for column-level lineage
    const lineageRelationships = Array.isArray(item.lineage_relationships)
      ? item.lineage_relationships : []

    // Build the display path
    let path
    if (logicalPath) {
      path = logicalPath
    } else if (deName) {
      path = deName
    } else if (deId) {
      path = `DE:${deId}`
    } else {
      path = `column_${order ?? item.id ?? result.length}`
    }

    result.push({
      path,
      type: physicalType ?? 'unknown',
      dataElementId: deId ?? null,
      order,
      specificInformation,
      lineageDetails,
      lineageRelationships,
      ddepId: typeof item.id === 'string' ? item.id : null,
    })
  }

  result.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))
  return result
}

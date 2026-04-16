/**
 * Column lineage inference engine — computes probable column-to-column
 * mappings at runtime when explicit lineage_relationships are absent.
 *
 * INFERENCE STRATEGIES (in priority order per PDF spec):
 *   1. Data Element exact match (confidence 0.9 HIGH)
 *   2. Normalized logical_path exact match (confidence 0.7 MEDIUM)
 *   3. Fuzzy logical_path match (confidence 0.5 LOW, threshold ≥ 0.85)
 *   4. Positional/order match (confidence 0.3, only when column counts equal)
 *
 * CRITICAL RULES:
 *   - Explicit lineage (lineage_relationships) ALWAYS overrides inferred
 *   - Inferred edges are RUNTIME-ONLY — never persisted automatically
 *   - Ambiguous matches are flagged with lower confidence
 *   - All inferred edges carry { type: 'inferred', confidence, reason }
 */

/**
 * @typedef {Object} ColumnMeta
 * @property {string} ddepId — UUID of the DDEP entry
 * @property {string} logicalPath — column name/path
 * @property {string|null} dataElementId — numeric DE ID or null
 * @property {number|null} order — column position
 * @property {string} distributionId — owning distribution numeric ID
 * @property {string} distributionName — owning distribution name
 * @property {boolean} hasExplicitLineage — true if lineage_relationships is non-empty
 */

/**
 * @typedef {Object} InferredColumnEdge
 * @property {string} type — always 'inferred'
 * @property {number} confidence — 0.0–1.0
 * @property {string} reason — inference method used
 * @property {string} sourceDistributionId
 * @property {string} sourceDistributionName
 * @property {string} sourcePathId — source DDEP UUID
 * @property {string} sourceLogicalPath
 * @property {string|null} sourceDataElementId
 * @property {string} targetDistributionId
 * @property {string} targetPathId — target DDEP UUID
 * @property {string} targetLogicalPath
 * @property {string|null} targetDataElementId
 */

/**
 * Normalize a column name for comparison.
 * Per PDF: lower(s).replace(non_alnum, "_").collapse("_")
 * @param {string} s
 * @returns {string}
 */
function normalize(s) {
  if (!s || typeof s !== 'string') return ''
  return s.toLowerCase().replace(/[^a-z0-9]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '')
}

/**
 * Simple string similarity (Jaccard on character bigrams).
 * Used for fuzzy matching — conservative threshold per PDF.
 * @param {string} a
 * @param {string} b
 * @returns {number} 0.0–1.0
 */
function bigramSimilarity(a, b) {
  if (!a || !b) return 0
  if (a === b) return 1
  const bigramsA = new Set()
  const bigramsB = new Set()
  for (let i = 0; i < a.length - 1; i++) bigramsA.add(a.substring(i, i + 2))
  for (let i = 0; i < b.length - 1; i++) bigramsB.add(b.substring(i, i + 2))
  if (bigramsA.size === 0 || bigramsB.size === 0) return 0
  let intersection = 0
  for (const bg of bigramsA) {
    if (bigramsB.has(bg)) intersection++
  }
  return intersection / (bigramsA.size + bigramsB.size - intersection)
}

/**
 * Extract ColumnMeta from distribution entity fields.
 * @param {import('../../types.js').EntityRecord} entity
 * @returns {ColumnMeta[]}
 */
export function extractColumnMeta(entity) {
  if (!entity || !Array.isArray(entity.fields)) return []
  return entity.fields.map((f, idx) => ({
    ddepId: f.ddepId ?? `synth-${entity.id}-${idx}`,
    logicalPath: f.path ?? `column_${idx}`,
    dataElementId: f.dataElementId ?? null,
    order: f.order ?? idx,
    distributionId: entity.id,
    distributionName: entity.name ?? entity.id,
    hasExplicitLineage: (f.resolvedLineageRelationships ?? []).length > 0
      || (f.lineageRelationships ?? []).length > 0,
  }))
}

/**
 * Compute inferred column lineage between an upstream distribution and
 * a downstream distribution.
 *
 * Only target columns WITHOUT explicit lineage are considered.
 * Returns an array of InferredColumnEdge objects.
 *
 * @param {ColumnMeta[]} upstreamCols — columns from the upstream distribution
 * @param {ColumnMeta[]} downstreamCols — columns from the downstream distribution
 * @param {object} [opts]
 * @param {boolean} [opts.enableFuzzy=true] — whether to use fuzzy name matching
 * @param {boolean} [opts.enablePositional=false] — whether to use positional matching
 * @param {number} [opts.fuzzyThreshold=0.85] — minimum similarity for fuzzy match
 * @returns {InferredColumnEdge[]}
 */
export function inferColumnLineage(upstreamCols, downstreamCols, opts = {}) {
  const {
    enableFuzzy = true,
    enablePositional = false,
    fuzzyThreshold = 0.85,
  } = opts

  /** @type {InferredColumnEdge[]} */
  const inferred = []
  const alreadyMatched = new Set() // target ddepIds that have been matched

  // Build upstream indexes
  const deIndex = new Map() // dataElementId → [ColumnMeta]
  const nameIndex = new Map() // normalized logical_path → [ColumnMeta]

  for (const col of upstreamCols) {
    if (col.dataElementId) {
      if (!deIndex.has(col.dataElementId)) deIndex.set(col.dataElementId, [])
      deIndex.get(col.dataElementId).push(col)
    }
    const normName = normalize(col.logicalPath)
    if (normName) {
      if (!nameIndex.has(normName)) nameIndex.set(normName, [])
      nameIndex.get(normName).push(col)
    }
  }

  // ── Strategy 1: Data Element exact match ──────────────────────────
  for (const target of downstreamCols) {
    if (target.hasExplicitLineage || alreadyMatched.has(target.ddepId)) continue
    if (!target.dataElementId) continue

    const candidates = deIndex.get(target.dataElementId)
    if (!candidates || candidates.length === 0) continue

    if (candidates.length === 1) {
      // Unique DE match → HIGH confidence
      const source = candidates[0]
      inferred.push(makeInferredEdge(source, target, 0.9, 'data_element_exact_match'))
      alreadyMatched.add(target.ddepId)
    } else {
      // Multiple DE matches — pick best by name similarity, confidence MEDIUM
      const targetNorm = normalize(target.logicalPath)
      let best = candidates[0]
      let bestSim = bigramSimilarity(targetNorm, normalize(best.logicalPath))
      for (let i = 1; i < candidates.length; i++) {
        const sim = bigramSimilarity(targetNorm, normalize(candidates[i].logicalPath))
        if (sim > bestSim) {
          best = candidates[i]
          bestSim = sim
        }
      }
      inferred.push(makeInferredEdge(best, target, 0.7, 'data_element_match_ambiguous'))
      alreadyMatched.add(target.ddepId)
    }
  }

  // ── Strategy 2: Normalized logical_path exact match ───────────────
  for (const target of downstreamCols) {
    if (target.hasExplicitLineage || alreadyMatched.has(target.ddepId)) continue

    const targetNorm = normalize(target.logicalPath)
    if (!targetNorm) continue

    const candidates = nameIndex.get(targetNorm)
    if (!candidates || candidates.length === 0) continue

    if (candidates.length === 1) {
      inferred.push(makeInferredEdge(candidates[0], target, 0.7, 'logical_path_exact_match'))
      alreadyMatched.add(target.ddepId)
    } else {
      // Multiple name matches — pick first with same DE if possible
      const withSameDe = target.dataElementId
        ? candidates.find(c => c.dataElementId === target.dataElementId)
        : null
      const best = withSameDe ?? candidates[0]
      inferred.push(makeInferredEdge(best, target, 0.5, 'logical_path_match_ambiguous'))
      alreadyMatched.add(target.ddepId)
    }
  }

  // ── Strategy 3: Fuzzy logical_path match ──────────────────────────
  if (enableFuzzy) {
    for (const target of downstreamCols) {
      if (target.hasExplicitLineage || alreadyMatched.has(target.ddepId)) continue

      const targetNorm = normalize(target.logicalPath)
      if (!targetNorm || targetNorm.length < 2) continue

      let bestSource = null
      let bestSim = 0

      for (const source of upstreamCols) {
        const sourceNorm = normalize(source.logicalPath)
        if (!sourceNorm || sourceNorm.length < 2) continue
        const sim = bigramSimilarity(targetNorm, sourceNorm)
        if (sim > bestSim) {
          bestSim = sim
          bestSource = source
        }
      }

      if (bestSource && bestSim >= fuzzyThreshold) {
        const confidence = bestSim >= 0.92 ? 0.5 : 0.3
        inferred.push(makeInferredEdge(bestSource, target, confidence,
          `fuzzy_name_match(${bestSim.toFixed(2)})`))
        alreadyMatched.add(target.ddepId)
      }
    }
  }

  // ── Strategy 4: Positional/order match (weak fallback) ────────────
  if (enablePositional) {
    const unmatchedTargets = downstreamCols.filter(
      t => !t.hasExplicitLineage && !alreadyMatched.has(t.ddepId)
    )

    if (unmatchedTargets.length > 0 && upstreamCols.length === downstreamCols.length) {
      const sortedUp = [...upstreamCols].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      const sortedDown = [...downstreamCols].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))

      for (let i = 0; i < sortedDown.length; i++) {
        const target = sortedDown[i]
        if (target.hasExplicitLineage || alreadyMatched.has(target.ddepId)) continue
        if (i < sortedUp.length) {
          inferred.push(makeInferredEdge(sortedUp[i], target, 0.3, 'positional_order_match'))
          alreadyMatched.add(target.ddepId)
        }
      }
    }
  }

  return inferred
}

/**
 * @param {ColumnMeta} source
 * @param {ColumnMeta} target
 * @param {number} confidence
 * @param {string} reason
 * @returns {InferredColumnEdge}
 */
function makeInferredEdge(source, target, confidence, reason) {
  return {
    type: 'inferred',
    confidence,
    reason,
    sourceDistributionId: source.distributionId,
    sourceDistributionName: source.distributionName,
    sourcePathId: source.ddepId,
    sourceLogicalPath: source.logicalPath,
    sourceDataElementId: source.dataElementId,
    targetDistributionId: target.distributionId,
    targetPathId: target.ddepId,
    targetLogicalPath: target.logicalPath,
    targetDataElementId: target.dataElementId,
  }
}

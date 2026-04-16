import { collectDirectedSubgraph } from '../lib/graphTraversal.js'
import { getLineageMetadataPort } from '../lineage/registry.js'

/**
 * ═══════════════════════════════════════════════════════════════════════
 *  CENTER-AS-ROOT RULE
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The selected center defines the TOP of the currently rendered graph.
 * Parent metadata ABOVE the center is NEVER augmented in.
 *
 *   • DATASET center      — dataset is the top of the hierarchy. The
 *                            graph may expand OUTWARD / DOWNWARD:
 *                              - sibling/related datasets (BFS)
 *                              - child distributions (structural)
 *                              - dist-to-dist lineage between visible
 *                                distributions (contextual)
 *
 *   • DISTRIBUTION center — distribution is the top of this view. The
 *                            graph only expands OUTWARD / DOWNWARD:
 *                              - peer distributions (BFS via DIST_PROVENANCE
 *                                and COLUMN_FLOW)
 *                            It does NOT add the parent dataset, nor any
 *                            dataset-layer nodes.
 *
 *   • Lower-level centers (future) — same rule: no parents are pulled in.
 * ═══════════════════════════════════════════════════════════════════════
 */

/**
 * Edge kinds that represent structural containment (parent → child)
 * rather than lineage flow. These are only augmented DOWNWARD from a
 * dataset center (center → child). They are NEVER used to walk upward
 * from a distribution center to its parent dataset.
 */
const STRUCTURAL_EDGE_KINDS = new Set([
  'DATASET_TO_DISTRIBUTION',
])

/**
 * Distribution-level edge kinds that are surfaced inside a dataset-centered
 * graph when both endpoint distributions are already visible (as child
 * distributions of visible datasets).
 */
const DISTRIBUTION_LINEAGE_EDGE_KINDS_PREFIX = [
  'DIST_PROVENANCE',
  'COLUMN_FLOW',
]

function isDistributionLineageEdge(edgeKind) {
  return DISTRIBUTION_LINEAGE_EDGE_KINDS_PREFIX.some(
    prefix => edgeKind === prefix || edgeKind.startsWith(prefix + ':')
  )
}

/**
 * @param {object} opts
 * @param {string} opts.center
 * @param {'UPSTREAM' | 'DOWNSTREAM' | 'BOTH'} opts.direction
 * @param {number} opts.degree
 * @param {'DATASET' | 'DISTRIBUTION'} opts.layer
 */
export function getLineageGraph(opts) {
  const { center, direction, degree, layer } = opts
  const metadata = getLineageMetadataPort()
  const edgesRaw =
    layer === 'DISTRIBUTION'
      ? metadata.getDistributionEdges()
      : metadata.getDatasetEdges()

  const { nodeIds, edges: subEdges } = collectDirectedSubgraph(
    direction,
    edgesRaw,
    center,
    degree
  )

  const augmentedNodeIds = new Set(nodeIds)
  const augmentedEdges = new Map()
  for (const e of subEdges) {
    augmentedEdges.set(e.id, e)
  }

  const entitiesById = metadata.getEntitiesById()

  if (layer === 'DATASET') {
    // ── DATASET-centered augmentation (downward only) ────────────────
    //
    // The center is a dataset — the top of the hierarchy. We expand
    // DOWNWARD: for every dataset in the BFS result, attach its child
    // distributions via structural DATASET_TO_DISTRIBUTION edges. Then
    // surface any distribution-level lineage edges whose BOTH endpoints
    // are already in the augmented node set — this lets users see
    // dist-to-dist provenance between sibling distributions without
    // leaving the dataset view.
    //
    // This never pulls in a parent (datasets have no parent metadata).

    const datasetIds = new Set()
    for (const id of nodeIds) {
      const entity = entitiesById.get(id)
      if (entity && entity.type === 'DATASET') {
        datasetIds.add(id)
      }
    }

    for (const edge of edgesRaw) {
      if (!STRUCTURAL_EDGE_KINDS.has(edge.edgeKind)) continue
      if (!datasetIds.has(edge.from)) continue

      augmentedNodeIds.add(edge.to)
      if (!augmentedEdges.has(edge.id)) {
        augmentedEdges.set(edge.id, edge)
      }
    }

    const distEdges = metadata.getDistributionEdges()
    for (const edge of distEdges) {
      if (!isDistributionLineageEdge(edge.edgeKind)) continue
      if (!augmentedNodeIds.has(edge.from) || !augmentedNodeIds.has(edge.to)) continue
      if (!augmentedEdges.has(edge.id)) {
        augmentedEdges.set(edge.id, edge)
      }
    }
  }

  // ── DISTRIBUTION-centered views (layer === 'DISTRIBUTION') ─────────
  //
  // The distribution IS the root of the currently rendered graph. We
  // DELIBERATELY do NOT add the parent dataset or any other dataset-layer
  // nodes here. The BFS over distribution-layer edges already produces
  // the correct outward exploration (peer distributions via DIST_PROVENANCE
  // and COLUMN_FLOW). Any attempt to augment parents would violate the
  // center-as-root rule.
  //
  // If the user wants to see the parent dataset, they can recenter on it
  // using the search or breadcrumb trail — clicking a dataset node would
  // make the dataset the new root, at which point showing its children
  // is correct (downward).

  // ── Build node list ────────────────────────────────────────────────
  const nodes = []
  for (const id of augmentedNodeIds) {
    const row = entitiesById.get(id)
    if (row) {
      nodes.push(toGraphNodeDto(row))
    } else {
      nodes.push({
        id,
        type: layer,
        name: 'Unknown',
        exists: false,
      })
    }
  }

  const warnings = []
  if (nodes.length >= 80) {
    warnings.push({
      code: 'RESULT_TRUNCATED',
      message: 'Node count is high; consider narrowing the search scope.',
    })
  }

  return {
    center,
    direction,
    degree,
    layer,
    nodes,
    edges: [...augmentedEdges.values()].map(toLineageEdgeDto),
    cursors: { upstream: null, downstream: null },
    hasMore: { upstream: false, downstream: false },
    warnings,
  }
}

function toGraphNodeDto(e) {
  return {
    id: e.id,
    type: e.type,
    name: e.name,
    exists: e.exists,
    owner: e.owner ?? null,
    platform: e.platform ?? null,
  }
}

function toLineageEdgeDto(e) {
  return {
    id: e.id,
    layer: e.layer,
    from: e.from,
    to: e.to,
    edgeKind: e.edgeKind,
    evidenceType: e.evidenceType,
    confidence: e.confidence ?? null,
    source: e.source ?? null,
    evidenceRef: e.evidenceRef ?? null,
    audit: e.audit ?? {
      createdAt: e.lastUpdated,
      lastUpdated: e.lastUpdated,
      updatedBy: e.updatedBy ?? 'unknown',
      actorType: 'SYSTEM',
    },
    lastUpdated: e.lastUpdated,
    updatedBy: e.updatedBy ?? null,
    manualLocked: Boolean(e.manualLocked),
  }
}

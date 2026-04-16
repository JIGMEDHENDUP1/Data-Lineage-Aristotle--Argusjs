import { isManualGraphLineage } from '@/lib/lineageEvidenceAuditUi'
import type {
  BuildLineageNodeDetailsInput,
  LineageNodeDetailsModel,
  LineageNodeEdgeQualitySummary,
  LineageNodeRelationships,
  NeighborKindGroup,
  RelatedNodeRef,
} from '@/types/lineageNodeDetails'
import type { GraphRenderEdge, GraphRenderNode, LineageGraphEntityKind } from '@/types/graphRenderModel'

/**
 * ═══════════════════════════════════════════════════════════════════════
 *  EDGE CLASSIFICATION RULES
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Each edge incident to the selected node is classified into ONE bucket
 * using two inputs: the edge kind AND the entity kinds on each end.
 *
 * 1. STRUCTURAL edges (DATASET_TO_DISTRIBUTION) represent ownership, not
 *    data flow. They always map to `parents` or `children` depending on
 *    which side the selected node is on:
 *      • selected node is on the FROM side  → other end is a CHILD
 *      • selected node is on the TO   side  → other end is a PARENT
 *
 * 2. All other edges are TRUE LINEAGE (data flow). Direction is taken
 *    from the edge's from→to:
 *      • selected node is on the TO   side  → other end is UPSTREAM
 *      • selected node is on the FROM side  → other end is DOWNSTREAM
 *    Then the bucket is further split by whether the other end shares
 *    the same entity kind (peer → same-level) or differs (cross-level).
 * ═══════════════════════════════════════════════════════════════════════
 */

const STRUCTURAL_EDGE_KINDS = new Set<string>([
  'DATASET_TO_DISTRIBUTION',
])

function isStructuralEdge(edgeKind: string): boolean {
  return STRUCTURAL_EDGE_KINDS.has(edgeKind)
}

const PREVIEW_CAP = 5

type BucketKey =
  | 'sameLevelUpstream'
  | 'sameLevelDownstream'
  | 'parents'
  | 'children'
  | 'crossLevelUpstream'
  | 'crossLevelDownstream'

function kindOrder(kind: LineageGraphEntityKind): number {
  switch (kind) {
    case 'DATASET': return 0
    case 'DISTRIBUTION': return 1
    case 'DATAELEMENT': return 2
    case 'FIELD': return 3
    case 'COLUMN': return 4
    default: return 99
  }
}

function degreeParamToLabel(param: BuildLineageNodeDetailsInput['graphDegreeParam']): string {
  if (param === '3PLUS') return '3+'
  return param
}

/**
 * Classify an edge incident to the selected node into exactly one bucket.
 *
 * Returns null if the edge is not actually incident (defensive guard) or
 * if the other endpoint can't be resolved from the node list.
 */
function classifyIncidentEdge(
  edge: GraphRenderEdge,
  selectedId: string,
  selectedKind: LineageGraphEntityKind,
  otherKind: LineageGraphEntityKind,
): BucketKey | null {
  const selectedIsFrom = edge.fromId === selectedId
  const selectedIsTo = edge.toId === selectedId
  if (!selectedIsFrom && !selectedIsTo) return null

  // ── Structural containment ────────────────────────────────────────
  if (isStructuralEdge(edge.edgeKind)) {
    return selectedIsFrom ? 'children' : 'parents'
  }

  // ── True lineage (data flow) ──────────────────────────────────────
  const isPeerKind = selectedKind === otherKind
  if (selectedIsTo) {
    return isPeerKind ? 'sameLevelUpstream' : 'crossLevelUpstream'
  }
  return isPeerKind ? 'sameLevelDownstream' : 'crossLevelDownstream'
}

/**
 * Convert a per-kind map of related node ids into sorted NeighborKindGroups.
 */
function mapToGroups(
  map: Map<LineageGraphEntityKind, Set<string>>,
  nodeById: Map<string, GraphRenderNode>,
): NeighborKindGroup[] {
  const groups: NeighborKindGroup[] = []
  for (const [kind, ids] of map) {
    const sortedIds = [...ids].sort((a, b) => {
      const la = nodeById.get(a)?.label ?? a
      const lb = nodeById.get(b)?.label ?? b
      return la.localeCompare(lb)
    })
    const previewIds = sortedIds.slice(0, PREVIEW_CAP)
    const items: RelatedNodeRef[] = previewIds.map((id) => ({
      id,
      label: nodeById.get(id)?.label ?? id,
    }))
    groups.push({
      entityKind: kind,
      items,
      count: ids.size,
      moreCount: Math.max(0, ids.size - PREVIEW_CAP),
    })
  }
  return groups.sort((a, b) => kindOrder(a.entityKind) - kindOrder(b.entityKind))
}

function buildRelationships(
  selectedNode: GraphRenderNode,
  edges: GraphRenderEdge[],
  nodes: GraphRenderNode[],
): LineageNodeRelationships {
  const nodeById = new Map<string, GraphRenderNode>()
  for (const n of nodes) nodeById.set(n.id, n)

  const bucketMaps: Record<BucketKey, Map<LineageGraphEntityKind, Set<string>>> = {
    sameLevelUpstream: new Map(),
    sameLevelDownstream: new Map(),
    parents: new Map(),
    children: new Map(),
    crossLevelUpstream: new Map(),
    crossLevelDownstream: new Map(),
  }

  let incident = 0
  const seenEdgeIds = new Set<string>()

  for (const e of edges) {
    if (seenEdgeIds.has(e.id)) continue
    seenEdgeIds.add(e.id)

    if (e.fromId !== selectedNode.id && e.toId !== selectedNode.id) continue
    incident++

    const otherId = e.fromId === selectedNode.id ? e.toId : e.fromId
    const otherNode = nodeById.get(otherId)
    if (!otherNode) continue

    const bucket = classifyIncidentEdge(e, selectedNode.id, selectedNode.entityKind, otherNode.entityKind)
    if (!bucket) continue

    const map = bucketMaps[bucket]
    let set = map.get(otherNode.entityKind)
    if (!set) {
      set = new Set<string>()
      map.set(otherNode.entityKind, set)
    }
    set.add(otherId)
  }

  return {
    sameLevelUpstream: mapToGroups(bucketMaps.sameLevelUpstream, nodeById),
    sameLevelDownstream: mapToGroups(bucketMaps.sameLevelDownstream, nodeById),
    parents: mapToGroups(bucketMaps.parents, nodeById),
    children: mapToGroups(bucketMaps.children, nodeById),
    crossLevelUpstream: mapToGroups(bucketMaps.crossLevelUpstream, nodeById),
    crossLevelDownstream: mapToGroups(bucketMaps.crossLevelDownstream, nodeById),
    totalIncidentEdges: incident,
  }
}

function buildEdgeQuality(
  nodeId: string,
  edges: GraphRenderEdge[],
): LineageNodeEdgeQualitySummary | null {
  const incident = edges.filter((e) => e.fromId === nodeId || e.toId === nodeId)
  if (incident.length === 0) return null

  const evidenceMap = new Map<string, number>()
  const confidences: number[] = []
  let lockedCount = 0
  const sources = new Set<string>()
  let manualEdgeCount = 0
  let automaticEdgeCount = 0
  let latestLastUpdated: string | null = null
  let latestUpdatedBy: string | null = null

  for (const e of incident) {
    evidenceMap.set(e.evidenceType, (evidenceMap.get(e.evidenceType) ?? 0) + 1)
    if (e.confidence != null) confidences.push(e.confidence)
    if (e.manualLocked) lockedCount++
    if (e.source != null && e.source !== '') sources.add(e.source)
    if (isManualGraphLineage(e.evidenceType, e.manualLocked)) {
      manualEdgeCount++
    } else {
      automaticEdgeCount++
    }
    const lu = e.lastUpdated
    if (lu && (!latestLastUpdated || lu > latestLastUpdated)) {
      latestLastUpdated = lu
      latestUpdatedBy = e.updatedBy ?? null
    }
  }

  const evidenceCounts = [...evidenceMap.entries()]
    .map(([evidenceType, count]) => ({ evidenceType, count }))
    .sort((a, b) => b.count - a.count || a.evidenceType.localeCompare(b.evidenceType))

  const confidenceMin = confidences.length ? Math.min(...confidences) : null
  const confidenceMax = confidences.length ? Math.max(...confidences) : null

  const sourceList = [...sources].sort()
  const sourcePreview =
    sourceList.length === 0
      ? null
      : sourceList.length <= 2
        ? sourceList.join(', ')
        : `${sourceList.slice(0, 2).join(', ')} +${sourceList.length - 2}`

  return {
    evidenceCounts,
    confidenceMin,
    confidenceMax,
    lockedCount,
    sourcePreview,
    manualEdgeCount,
    automaticEdgeCount,
    latestLastUpdated,
    latestUpdatedBy,
  }
}

export function buildLineageNodeDetailsModel(
  input: BuildLineageNodeDetailsInput,
): LineageNodeDetailsModel | null {
  const { node, payload, graphDirection, graphDegreeParam, enrichment } = input
  if (!node) return null

  const graphLayer = payload?.viewMode ?? node.entityKind
  const centerId = payload?.centerId ?? null

  const centerNode = payload?.nodes.find((n) => n.id === centerId) ?? null
  const centerLabel = centerNode?.label ?? null

  const edges = payload?.edges ?? []
  const incidentEdgeCount = edges.filter((e) => e.fromId === node.id || e.toId === node.id).length

  const relationships =
    payload ? buildRelationships(node, edges, payload.nodes) : null

  const edgeQuality =
    payload && incidentEdgeCount > 0 ? buildEdgeQuality(node.id, edges) : null

  const graphDegreeLabel =
    input.graphDegreeNumeric != null
      ? String(input.graphDegreeNumeric)
      : degreeParamToLabel(graphDegreeParam)

  return {
    node,
    graphLayer,
    graphDirection,
    graphDegreeLabel,
    centerId,
    centerLabel,
    relationships,
    incidentEdgeCount,
    edgeQuality,
    enrichment,
  }
}

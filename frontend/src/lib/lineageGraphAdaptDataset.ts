import type { LineageGraphResponse } from '@/types/lineage'
import type {
  GraphRenderEdge,
  GraphRenderNode,
  GraphRenderPayload,
  LineageGraphEntityKind,
} from '@/types/graphRenderModel'

function toEntityKind(value: string): LineageGraphEntityKind {
  if (value === 'DISTRIBUTION') return 'DISTRIBUTION'
  if (value === 'COLUMN') return 'COLUMN'
  if (value === 'DATAELEMENT') return 'DATAELEMENT'
  if (value === 'FIELD') return 'FIELD'
  if (value === 'DATASET') return 'DATASET'
  return 'DATASET'
}

/**
 * Edge-kind priority for consolidation.
 * When multiple edges exist between the same pair of nodes, the edge
 * with the LOWEST priority number wins as the "primary" label.
 *
 * PROVENANCE / DIST_PROVENANCE are the strongest signals —
 * they should be the visible label. COLUMN_FLOW is supporting
 * detail that belongs in the column lineage view, not as a
 * competing label on the main distribution graph.
 */
function edgeKindPriority(kind: string): number {
  if (kind.startsWith('PROVENANCE')) return 0
  if (kind.startsWith('DIST_PROVENANCE')) return 1
  if (kind === 'DATASET_TO_DATASET') return 2
  if (kind === 'DATASET_TO_DISTRIBUTION') return 3
  if (kind === 'COLUMN_FLOW') return 4
  return 5
}

/**
 * Consolidate edges that share the same (fromId, toId) pair.
 *
 * At the distribution level the graph often produces BOTH a
 * `DIST_PROVENANCE` edge AND a `COLUMN_FLOW` edge between the
 * same two distribution nodes. Rendering both creates duplicate
 * arrows and noisy labels. This function merges them into one
 * representative edge, keeping the highest-priority edge kind
 * and noting supplementary kinds in a tooltip-friendly field.
 *
 * STRUCTURAL edges (`DATASET_TO_DISTRIBUTION`) are NEVER merged —
 * they serve a different visual purpose (collapse/expand) and
 * must stay distinct.
 *
 * IMPORTANT: only edges between the SAME ordered (from→to) pair
 * are considered duplicates. A→B and B→A are different.
 */
function consolidateEdges(edges: GraphRenderEdge[]): GraphRenderEdge[] {
  const STRUCTURAL_KINDS = new Set(['DATASET_TO_DISTRIBUTION'])

  const structural: GraphRenderEdge[] = []
  const lineage: GraphRenderEdge[] = []

  for (const e of edges) {
    if (STRUCTURAL_KINDS.has(e.edgeKind)) {
      structural.push(e)
    } else {
      lineage.push(e)
    }
  }

  // Group lineage edges by directed pair
  const pairMap = new Map<string, GraphRenderEdge[]>()
  for (const e of lineage) {
    const key = `${e.fromId}::${e.toId}`
    let arr = pairMap.get(key)
    if (!arr) { arr = []; pairMap.set(key, arr) }
    arr.push(e)
  }

  const consolidated: GraphRenderEdge[] = []

  for (const group of pairMap.values()) {
    if (group.length === 1) {
      consolidated.push(group[0])
      continue
    }

    // Pick the highest-priority edge as the primary representative
    group.sort((a, b) => edgeKindPriority(a.edgeKind) - edgeKindPriority(b.edgeKind))
    const primary = group[0]

    // Collect supplementary edge kind labels for tooltip / detail use
    const supplementaryKinds = group
      .slice(1)
      .map(e => e.edgeKind)
      .filter(k => k !== primary.edgeKind)

    consolidated.push({
      ...primary,
      // Stash supplementary info so detail views can show it if needed
      raw: {
        ...(primary.raw && typeof primary.raw === 'object' ? primary.raw : {}),
        _consolidatedFrom: group.map(e => ({ id: e.id, edgeKind: e.edgeKind })),
        _supplementaryKinds: supplementaryKinds,
      },
    })
  }

  return [...structural, ...consolidated]
}

/**
 * Maps `GET /lineage/graph` (dataset or distribution layer) into the shared render model.
 *
 * The graph only contains DATASET and DISTRIBUTION nodes.
 * Column/field lineage is handled in the detail drawer via useLineageColumnExplorer.
 *
 * EDGE CONSOLIDATION: duplicate edges between the same node pair are
 * merged into one clean connection. Column-flow detail is preserved
 * in the raw payload for the detail panel but does not clutter the
 * main graph as a separate arrow.
 */
export function adaptLineageGraphResponse(res: LineageGraphResponse): GraphRenderPayload {
  const viewMode: LineageGraphEntityKind = res.layer === 'DISTRIBUTION' ? 'DISTRIBUTION' : 'DATASET'

  const nodes: GraphRenderNode[] = res.nodes.map((n) => ({
    id: n.id,
    label: n.name,
    entityKind: toEntityKind(String(n.type)),
    exists: n.exists,
    isCenter: n.id === res.center,
    owner: n.owner ?? null,
    platform: n.platform ?? null,
    subLabel: null,
  }))

  const rawEdges: GraphRenderEdge[] = res.edges.map((e) => ({
    id: e.id,
    fromId: e.from,
    toId: e.to,
    entityKind: toEntityKind(e.layer),
    edgeKind: e.edgeKind,
    evidenceType: e.evidenceType,
    confidence: e.confidence,
    source: e.source,
    manualLocked: e.manualLocked,
    lastUpdated: e.lastUpdated,
    updatedBy: e.updatedBy,
    raw: e,
  }))

  const edges = consolidateEdges(rawEdges)

  return {
    viewMode,
    centerId: res.center,
    nodes,
    edges,
    warnings: res.warnings,
  }
}

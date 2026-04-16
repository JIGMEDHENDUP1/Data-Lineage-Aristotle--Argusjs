<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import GraphNodeCard from '@/components/lineage/graph/GraphNodeCard.vue'
import GraphColumnChip from '@/components/lineage/graph/GraphColumnChip.vue'
import {
  useDistributionColumnExpansion,
  buildColumnNodeId,
  buildColumnNodeIdFromRef,
} from '@/composables/useDistributionColumnExpansion'
import type { GraphRenderEdge, GraphRenderNode, GraphRenderPayload } from '@/types/graphRenderModel'
import type { ColumnDetailEntry } from '@/types/columnLineageDetail'

const props = defineProps<{
  payload: GraphRenderPayload | null
  selectedId: string | null
}>()

const emit = defineEmits<{
  select: [nodeId: string]
}>()

// ═══════════════════════════════════════════════════════════════════════
//  DISTRIBUTION GROUPING / PROGRESSIVE EXPANSION  (dataset → distribution)
// ═══════════════════════════════════════════════════════════════════════

const collapseDistributions = computed(() =>
  props.payload?.viewMode === 'DATASET',
)

const STRUCTURAL_EDGE_KINDS = new Set(['DATASET_TO_DISTRIBUTION'])

const childDistInfo = computed(() => {
  const childMap = new Map<string, GraphRenderNode[]>()
  const childIds = new Set<string>()

  if (!props.payload || !collapseDistributions.value) {
    return { childMap, childIds }
  }

  const nodeById = new Map<string, GraphRenderNode>()
  for (const n of props.payload.nodes) nodeById.set(n.id, n)

  for (const edge of props.payload.edges) {
    if (!STRUCTURAL_EDGE_KINDS.has(edge.edgeKind)) continue
    const from = nodeById.get(edge.fromId)
    const to = nodeById.get(edge.toId)
    if (!from || !to) continue
    if (from.entityKind === 'DATASET' && to.entityKind === 'DISTRIBUTION') {
      childIds.add(to.id)
      let arr = childMap.get(from.id)
      if (!arr) { arr = []; childMap.set(from.id, arr) }
      if (!arr.some(c => c.id === to.id)) arr.push(to)
    }
  }

  return { childMap, childIds }
})

const expandedIds = ref(new Set<string>())
const expandVersion = ref(0)

function toggleExpand(id: string) {
  const next = new Set(expandedIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expandedIds.value = next
  expandVersion.value++
}

const visibleNodeIds = computed(() => {
  const ids = new Set<string>()
  if (!props.payload) return ids
  const { childIds, childMap } = childDistInfo.value
  for (const node of props.payload.nodes) {
    if (!childIds.has(node.id)) ids.add(node.id)
  }
  for (const [parentId, children] of childMap) {
    if (expandedIds.value.has(parentId)) {
      for (const child of children) ids.add(child.id)
    }
  }
  return ids
})

// ═══════════════════════════════════════════════════════════════════════
//  COLUMN EXPANSION  (distribution → columns)
// ═══════════════════════════════════════════════════════════════════════
//
// A second, orthogonal level of expansion: any visible DISTRIBUTION node
// can be drilled into to reveal its columns as chips beneath the card,
// together with SVG column-to-column lineage connectors.

const colExp = useDistributionColumnExpansion()

/**
 * Resolve a column entry within a distribution, falling back from `pathId`
 * (ddepId) to `logicalPath` (path). Backend edges and frontend chip DOM IDs
 * don't always agree on which identifier is populated — one side may have
 * a ddepId while the other has only a logical path. This fallback prevents
 * silently dropping column lineage edges (the "missing arrows" bug) when
 * that mismatch happens.
 */
function findColumnInDist(
  distId: string,
  pathId: string | null | undefined,
  logicalPath: string | null | undefined,
): ColumnDetailEntry | null {
  const cols = colExp.getColumns(distId)
  if (pathId) {
    const byId = cols.find(c => c.ddepId === pathId)
    if (byId) return byId
  }
  if (logicalPath) {
    const byPath = cols.find(c => c.path === logicalPath)
    if (byPath) return byPath
  }
  return null
}

/** Local highlight for a single column chip (does not affect the drawer). */
const selectedColumnNodeId = ref<string | null>(null)

function toggleColumnExpand(distId: string) {
  void colExp.toggle(distId)
  // Dismiss any column selection that may become invisible
  if (selectedColumnNodeId.value?.startsWith(distId + '::col::')) {
    selectedColumnNodeId.value = null
  }
}

function onColumnSelect(columnNodeId: string) {
  selectedColumnNodeId.value =
    selectedColumnNodeId.value === columnNodeId ? null : columnNodeId
}

/** Which distributions are currently visible in the graph (top-level OR expanded children). */
const visibleDistributionIds = computed<Set<string>>(() => {
  const ids = new Set<string>()
  if (!props.payload) return ids
  for (const id of visibleNodeIds.value) {
    const node = props.payload.nodes.find(n => n.id === id)
    if (node?.entityKind === 'DISTRIBUTION' && node.exists) ids.add(id)
  }
  return ids
})

/** True when the given distribution node is eligible for column expansion. */
function isColumnExpandable(node: GraphRenderNode): boolean {
  return node.entityKind === 'DISTRIBUTION' && node.exists
}

/** Known (post-fetch) column count for the given distribution, or null when unknown. */
function knownColumnCount(distId: string): number | null {
  const data = colExp.getData(distId)
  return data ? data.columns.length : null
}

/**
 * Per-target-column lineage summary used to decorate chips with the
 * ↑ (explicit) / ≈ (inferred) badges.
 */
const columnChipMeta = computed(() => {
  /** columnNodeId → { hasUpstream, inferred } */
  const map = new Map<string, { hasUpstream: boolean; upstreamIsInferred: boolean }>()
  for (const distId of colExp.expandedIds.value) {
    const edges = colExp.getEdges(distId)
    for (const edge of edges) {
      // Resolve to the *actual* chip DOM id by consulting the loaded
      // column list. Using the resolved entry's ddepId||path guarantees
      // the badge key matches `buildColumnNodeId(...)` used on the chip
      // wrapper, even when the edge references the column by logicalPath
      // and the chip is keyed by ddepId (or vice versa).
      const tgtCol = findColumnInDist(
        edge.targetDistributionId,
        edge.targetPathId,
        edge.targetLogicalPath,
      )
      const tgtId = tgtCol
        ? buildColumnNodeId(edge.targetDistributionId, tgtCol)
        : buildColumnNodeIdFromRef(
            edge.targetDistributionId,
            edge.targetPathId,
            edge.targetLogicalPath,
          )
      const prev = map.get(tgtId)
      const isInferred = edge.type === 'inferred'
      if (!prev) {
        map.set(tgtId, { hasUpstream: true, upstreamIsInferred: isInferred })
      } else if (prev.upstreamIsInferred && !isInferred) {
        // Any explicit edge wins over inferred for the badge
        map.set(tgtId, { hasUpstream: true, upstreamIsInferred: false })
      }
    }
  }
  return map
})

function chipMetaFor(columnNodeId: string) {
  return columnChipMeta.value.get(columnNodeId) ?? { hasUpstream: false, upstreamIsInferred: false }
}

/**
 * All column-level render edges to draw on the SVG overlay.
 *
 * Three cases per ColumnLineageEdge from an expanded target distribution:
 *   (a) Source distribution is also expanded → column-to-column SVG
 *   (b) Source distribution is in the graph but NOT expanded → draw a
 *       connector from the source DISTRIBUTION CARD to the target column
 *       chip (gives the user a visual cue they can expand to see which
 *       source column feeds this target column)
 *   (c) Source distribution is entirely outside the current graph →
 *       drop the SVG line; the chip still carries an ↑/≈ badge
 */
interface ColumnRenderEdge {
  id: string
  fromDomId: string
  toDomId: string
  type: 'explicit' | 'inferred'
  confidence: number
  reason: string
  sourceDistId: string | null
  targetDistId: string
  sourceColumnId: string | null
  targetColumnId: string
  kind: 'col-to-col' | 'dist-to-col'
}

const columnRenderEdges = computed<ColumnRenderEdge[]>(() => {
  const result: ColumnRenderEdge[] = []
  if (!props.payload) return result

  const expanded = colExp.expandedIds.value
  const visibleDists = visibleDistributionIds.value
  // Track (from→to) DOM-id pairs so we never draw duplicate lines when
  // explicit + inferred coexist for the same column pairing.
  const seen = new Set<string>()

  for (const targetDistId of expanded) {
    const edges = colExp.getEdges(targetDistId)
    if (edges.length === 0) continue

    for (const e of edges) {
      // Resolve the target chip by looking up the actual column entry —
      // this keeps the edge endpoint in lockstep with the rendered chip's
      // DOM id, even under ddepId/logicalPath mismatches.
      const tgtCol = findColumnInDist(
        targetDistId,
        e.targetPathId,
        e.targetLogicalPath,
      )
      if (!tgtCol) continue
      const targetColumnId = buildColumnNodeId(targetDistId, tgtCol)

      const srcDistId = e.sourceDistributionId
      let fromDomId: string
      let sourceColumnId: string | null = null
      let kind: 'col-to-col' | 'dist-to-col'

      if (srcDistId && expanded.has(srcDistId)) {
        // Case (a): source distribution is expanded — draw col→col
        const srcCol = findColumnInDist(
          srcDistId,
          e.sourcePathId,
          e.sourceLogicalPath,
        )
        if (!srcCol) continue // source column not in loaded list
        const srcColumnId = buildColumnNodeId(srcDistId, srcCol)
        fromDomId = srcColumnId
        sourceColumnId = srcColumnId
        kind = 'col-to-col'
      } else if (srcDistId && visibleDists.has(srcDistId)) {
        // Case (b): source distribution is on-graph but collapsed — draw dist→col
        fromDomId = srcDistId
        kind = 'dist-to-col'
      } else {
        // Case (c): source distribution is off-graph — no SVG line
        continue
      }

      const pairKey = `${fromDomId}→${targetColumnId}`
      if (seen.has(pairKey)) continue
      seen.add(pairKey)

      result.push({
        id: `colE::${pairKey}`,
        fromDomId,
        toDomId: targetColumnId,
        type: e.type,
        confidence: e.confidence,
        reason: e.reason,
        sourceDistId: srcDistId,
        targetDistId,
        sourceColumnId,
        targetColumnId,
        kind,
      })
    }
  }

  return result
})

// ═══════════════════════════════════════════════════════════════════════
//  RESET ON GRAPH CHANGE
// ═══════════════════════════════════════════════════════════════════════

watch(
  () => props.payload?.centerId,
  () => {
    colExp.reset()
    selectedColumnNodeId.value = null
  },
)

// ═══════════════════════════════════════════════════════════════════════
//  LAYERED COLUMN ASSIGNMENT (Sugiyama-inspired)
// ═══════════════════════════════════════════════════════════════════════

interface ColumnEntry {
  node: GraphRenderNode
  children: GraphRenderNode[]
}

interface ColumnGroup {
  col: number
  entries: ColumnEntry[]
}

function entityKindPriority(kind: string): number {
  switch (kind) {
    case 'DATAELEMENT': return 0
    case 'DATASET': return 1
    case 'DISTRIBUTION': return 2
    case 'COLUMN': return 3
    case 'FIELD': return 3
    default: return 1
  }
}

function buildColumns(
  payload: GraphRenderPayload,
  childIds: Set<string>,
  childMap: Map<string, GraphRenderNode[]>,
): ColumnGroup[] {
  const { centerId, nodes, edges } = payload
  const primaryNodes = nodes.filter(n => !childIds.has(n.id))
  const primaryEdges = edges.filter(
    e => !childIds.has(e.fromId) && !childIds.has(e.toId),
  )

  if (primaryNodes.length === 0) return []

  const assigned = new Map<string, number>()
  assigned.set(centerId, 0)

  const fwd = new Map<string, string[]>()
  const rev = new Map<string, string[]>()
  for (const e of primaryEdges) {
    let a = fwd.get(e.fromId)
    if (!a) { a = []; fwd.set(e.fromId, a) }
    a.push(e.toId)
    let b = rev.get(e.toId)
    if (!b) { b = []; rev.set(e.toId, b) }
    b.push(e.fromId)
  }

  // Forward BFS (downstream)
  let queue: Array<{ id: string; c: number }>
  queue = (fwd.get(centerId) ?? []).map(id => ({ id, c: 1 }))
  while (queue.length) {
    const { id, c } = queue.shift()!
    if (assigned.has(id)) continue
    assigned.set(id, c)
    for (const n of fwd.get(id) ?? []) {
      if (!assigned.has(n)) queue.push({ id: n, c: c + 1 })
    }
  }

  // Reverse BFS (upstream)
  queue = (rev.get(centerId) ?? []).map(id => ({ id, c: -1 }))
  while (queue.length) {
    const { id, c } = queue.shift()!
    if (assigned.has(id)) continue
    assigned.set(id, c)
    for (const n of rev.get(id) ?? []) {
      if (!assigned.has(n)) queue.push({ id: n, c: c - 1 })
    }
  }

  for (const node of primaryNodes) {
    if (!assigned.has(node.id)) assigned.set(node.id, 0)
  }

  // Entity-kind-aware refinement
  const nodeById = new Map<string, GraphRenderNode>()
  for (const n of primaryNodes) nodeById.set(n.id, n)

  const colBuckets = new Map<number, string[]>()
  for (const [id, col] of assigned) {
    let arr = colBuckets.get(col)
    if (!arr) { arr = []; colBuckets.set(col, arr) }
    arr.push(id)
  }

  const refined = new Map<string, number>()
  for (const [col, ids] of colBuckets) {
    const kinds = new Set(ids.map(id => nodeById.get(id)?.entityKind ?? 'DATASET'))
    if (kinds.size <= 1) {
      for (const id of ids) refined.set(id, col)
    } else {
      for (const id of ids) {
        const node = nodeById.get(id)
        const priority = entityKindPriority(node?.entityKind ?? 'DATASET')
        refined.set(id, col + priority * 0.1)
      }
    }
  }

  const uniqueCols = [...new Set(refined.values())].sort((a, b) => a - b)
  const colIndexMap = new Map<number, number>()
  uniqueCols.forEach((c, i) => colIndexMap.set(c, i))

  const finalAssigned = new Map<string, number>()
  for (const [id, col] of refined) {
    finalAssigned.set(id, colIndexMap.get(col) ?? 0)
  }

  // Crossing minimization
  const buckets = new Map<number, ColumnEntry[]>()
  for (const node of primaryNodes) {
    const c = finalAssigned.get(node.id) ?? 0
    let arr = buckets.get(c)
    if (!arr) { arr = []; buckets.set(c, arr) }
    arr.push({ node, children: childMap.get(node.id) ?? [] })
  }

  const keys = [...buckets.keys()].sort((a, b) => a - b)

  for (let pass = 0; pass < 2; pass++) {
    const order = pass === 0 ? keys : [...keys].reverse()
    const positionInCol = new Map<string, number>()

    for (const colKey of order) {
      const entries = buckets.get(colKey)!
      const barycenters = entries.map(entry => {
        const neighbors: number[] = []
        for (const e of primaryEdges) {
          let neighborId: string | null = null
          if (e.fromId === entry.node.id) neighborId = e.toId
          else if (e.toId === entry.node.id) neighborId = e.fromId
          if (neighborId && positionInCol.has(neighborId)) {
            neighbors.push(positionInCol.get(neighborId)!)
          }
        }
        const bc = neighbors.length > 0
          ? neighbors.reduce((a, b) => a + b, 0) / neighbors.length
          : Infinity
        return { entry, bc }
      })

      barycenters.sort((a, b) => {
        if (a.bc === Infinity && b.bc === Infinity) return 0
        if (a.bc === Infinity) return 1
        if (b.bc === Infinity) return -1
        return a.bc - b.bc
      })

      const sorted = barycenters.map(b => b.entry)
      buckets.set(colKey, sorted)
      sorted.forEach((entry, i) => positionInCol.set(entry.node.id, i))
    }
  }

  return keys.map(c => ({ col: c, entries: buckets.get(c)! }))
}

const columns = computed(() => {
  if (!props.payload) return []
  const { childIds, childMap } = childDistInfo.value
  return buildColumns(props.payload, childIds, childMap)
})

// ═══════════════════════════════════════════════════════════════════════
//  SVG CONNECTORS
// ═══════════════════════════════════════════════════════════════════════

interface Connector {
  id: string
  d: string
  mx: number
  my: number
  label: string
  active: boolean
  fromId: string
  toId: string
  /** Connector style category — drives stroke color/width/dash. */
  category: 'main' | 'col-to-col' | 'dist-to-col'
  /** Column-edge flavor (only used when category !== 'main'). */
  colType?: 'explicit' | 'inferred'
}

const graphRef = ref<HTMLElement | null>(null)
const svgW = ref(0)
const svgH = ref(0)
const connectors = ref<Connector[]>([])
const revealedEdgeId = ref<string | null>(null)

function shortLabel(edge: GraphRenderEdge): string {
  const kind = edge.edgeKind
  const raw = edge.raw as Record<string, unknown> | undefined
  const supplementary = (raw?._supplementaryKinds ?? []) as string[]

  let primary: string
  if (kind.startsWith('PROVENANCE:')) primary = kind.slice(11)
  else if (kind === 'PROVENANCE') primary = 'provenance'
  else if (kind.startsWith('DIST_PROVENANCE:')) primary = kind.slice(16)
  else if (kind === 'DIST_PROVENANCE') primary = 'provenance'
  else if (kind === 'COLUMN_FLOW') primary = 'column flow'
  else {
    primary = kind
      .replace(/^DATASET_TO_/, '')
      .replace(/^DISTRIBUTION_TO_/, '')
      .replace(/_/g, ' ')
      .toLowerCase()
  }

  if (supplementary.length > 0) {
    const extras = supplementary
      .map(k => {
        if (k === 'COLUMN_FLOW') return '+columns'
        if (k.startsWith('DIST_PROVENANCE')) return '+dist prov'
        if (k.startsWith('PROVENANCE')) return '+prov'
        return ''
      })
      .filter(Boolean)
    if (extras.length > 0) return `${primary} (${extras.join(', ')})`
  }

  return primary
}

function shortLabelForColumnEdge(edge: ColumnRenderEdge): string {
  if (edge.type === 'inferred') {
    if (edge.reason === 'data_element_exact_match') return 'inferred (data element)'
    if (edge.reason === 'normalized_name_match') return 'inferred (name)'
    if (edge.reason === 'fuzzy_name_match') return 'inferred (fuzzy)'
    if (edge.reason === 'positional') return 'inferred (positional)'
    return 'inferred'
  }
  return 'column lineage'
}

/**
 * Compute anchor coordinates + orthogonal-elbow path between two DOM rects.
 * Shared by both main graph edges and column-level edges.
 *
 * Visual style inspired by Marquez's `ElbowEdge`: clean polyline routing
 * with rounded corner bends. Edges leave one side of a node, make a single
 * (or double) right-angle bend, and arrive at the target — no spaghetti
 * free-form bezier curves, no crossings that could be avoided by routing.
 *
 * IMPORTANT: coordinates are returned in the SVG's own coordinate space,
 * which matches the `.flow` container's scrollable content (NOT the
 * viewport). Caller passes `scrollX` / `scrollY` so the coordinates
 * correctly track nodes when the user scrolls the canvas horizontally
 * (`.flow` has `overflow-x: auto`). Without the scroll offset, arrows
 * slide off their anchor nodes as soon as the user scrolls.
 */
function geometryFor(
  fe: HTMLElement,
  te: HTMLElement,
  cRect: DOMRect,
  scrollX: number,
  scrollY: number,
): { x1: number; y1: number; x2: number; y2: number; d: string } {
  const fr = fe.getBoundingClientRect()
  const tr = te.getBoundingClientRect()

  let x1: number, y1: number, x2: number, y2: number
  let orientation: 'h' | 'v'

  if (fr.right <= tr.left + 4) {
    // Left → right (standard layered edge: upstream → downstream)
    x1 = fr.right - cRect.left + scrollX
    y1 = fr.top + fr.height / 2 - cRect.top + scrollY
    x2 = tr.left - cRect.left + scrollX
    y2 = tr.top + tr.height / 2 - cRect.top + scrollY
    orientation = 'h'
  } else if (tr.right <= fr.left + 4) {
    // Right → left (feedback / back-edge — still orthogonal)
    x1 = fr.left - cRect.left + scrollX
    y1 = fr.top + fr.height / 2 - cRect.top + scrollY
    x2 = tr.right - cRect.left + scrollX
    y2 = tr.top + tr.height / 2 - cRect.top + scrollY
    orientation = 'h'
  } else {
    // Same column — route vertically between top/bottom anchors
    x1 = fr.left + fr.width / 2 - cRect.left + scrollX
    y1 = fr.bottom - cRect.top + 2 + scrollY
    x2 = tr.left + tr.width / 2 - cRect.left + scrollX
    y2 = tr.top - cRect.top - 2 + scrollY
    orientation = 'v'
  }

  // Rounded orthogonal elbow routing. Corner radius is clamped so it never
  // exceeds half the shortest segment — this prevents the quadratic curve
  // from overshooting on tight layouts (expanded column chips etc.).
  const R = 8
  let d: string

  if (orientation === 'h') {
    const midX = (x1 + x2) / 2
    if (Math.abs(y2 - y1) < 0.5) {
      // Perfectly horizontal — one straight line
      d = `M ${x1} ${y1} L ${x2} ${y2}`
    } else {
      const dirX = x2 > x1 ? 1 : -1
      const dirY = y2 > y1 ? 1 : -1
      const rr = Math.max(
        0,
        Math.min(R, Math.abs(midX - x1), Math.abs(midX - x2), Math.abs(y2 - y1) / 2),
      )
      const m1x = midX - dirX * rr
      const m2x = midX + dirX * rr
      const m1y = y1 + dirY * rr
      const m2y = y2 - dirY * rr
      d =
        `M ${x1} ${y1}` +
        ` L ${m1x} ${y1}` +
        ` Q ${midX} ${y1}, ${midX} ${m1y}` +
        ` L ${midX} ${m2y}` +
        ` Q ${midX} ${y2}, ${m2x} ${y2}` +
        ` L ${x2} ${y2}`
    }
  } else {
    const midY = (y1 + y2) / 2
    if (Math.abs(x2 - x1) < 0.5) {
      d = `M ${x1} ${y1} L ${x2} ${y2}`
    } else {
      const dirY = y2 > y1 ? 1 : -1
      const dirX = x2 > x1 ? 1 : -1
      const rr = Math.max(
        0,
        Math.min(R, Math.abs(midY - y1), Math.abs(midY - y2), Math.abs(x2 - x1) / 2),
      )
      const m1y = midY - dirY * rr
      const m2y = midY + dirY * rr
      const m1x = x1 + dirX * rr
      const m2x = x2 - dirX * rr
      d =
        `M ${x1} ${y1}` +
        ` L ${x1} ${m1y}` +
        ` Q ${x1} ${midY}, ${m1x} ${midY}` +
        ` L ${m2x} ${midY}` +
        ` Q ${x2} ${midY}, ${x2} ${m2y}` +
        ` L ${x2} ${y2}`
    }
  }

  return { x1, y1, x2, y2, d }
}

function buildConnector(
  edge: GraphRenderEdge,
  fe: HTMLElement,
  te: HTMLElement,
  cRect: DOMRect,
  scrollX: number,
  scrollY: number,
  selectedId: string | null,
): Connector | null {
  const { x1, y1, x2, y2, d } = geometryFor(fe, te, cRect, scrollX, scrollY)
  return {
    id: edge.id,
    d,
    mx: (x1 + x2) / 2,
    my: (y1 + y2) / 2,
    label: shortLabel(edge),
    active: edge.fromId === selectedId || edge.toId === selectedId,
    fromId: edge.fromId,
    toId: edge.toId,
    category: 'main',
  }
}

function buildColumnConnector(
  edge: ColumnRenderEdge,
  fe: HTMLElement,
  te: HTMLElement,
  cRect: DOMRect,
  scrollX: number,
  scrollY: number,
  selectedId: string | null,
  selectedColId: string | null,
): Connector | null {
  const { x1, y1, x2, y2, d } = geometryFor(fe, te, cRect, scrollX, scrollY)

  const touchesSelectedNode =
    selectedId !== null &&
    (edge.sourceDistId === selectedId || edge.targetDistId === selectedId)
  const touchesSelectedCol =
    selectedColId !== null &&
    (edge.sourceColumnId === selectedColId || edge.targetColumnId === selectedColId)

  return {
    id: edge.id,
    d,
    mx: (x1 + x2) / 2,
    my: (y1 + y2) / 2,
    label: shortLabelForColumnEdge(edge),
    active: touchesSelectedNode || touchesSelectedCol,
    fromId: edge.fromDomId,
    toId: edge.toDomId,
    category: edge.kind,
    colType: edge.type,
  }
}

function onEdgeClick(connectorId: string) {
  revealedEdgeId.value = revealedEdgeId.value === connectorId ? null : connectorId
}

function dismissEdgeTooltip() {
  revealedEdgeId.value = null
}

function shouldShowLabel(c: Connector): boolean {
  return c.active || revealedEdgeId.value === c.id
}

function recompute() {
  const el = graphRef.value
  if (!el || !props.payload) {
    connectors.value = []
    return
  }

  svgW.value = el.scrollWidth
  svgH.value = el.scrollHeight

  const cRect = el.getBoundingClientRect()
  // Scroll offsets: the SVG is absolutely positioned inside `.flow` and
  // scrolls *with* the content. Arrow endpoints must be expressed in the
  // SVG's (content-box) coordinate space, which is `viewport distance +
  // scrollLeft/Top`. Without this, arrows drift off their anchor nodes
  // as soon as the user scrolls the canvas.
  const scrollX = el.scrollLeft
  const scrollY = el.scrollTop
  const nodeEls = new Map<string, HTMLElement>()
  el.querySelectorAll<HTMLElement>('[data-node-id]').forEach(n => {
    const nid = n.dataset.nodeId
    if (nid) nodeEls.set(nid, n)
  })

  // Keep the per-card ResizeObserver in sync with the current set of
  // rendered node elements. Any card resize (e.g. label wrap on hover,
  // chip insertion) then triggers a coalesced recompute — catching the
  // long-tail cases where a transition finishes but the container-level
  // ResizeObserver didn't fire because only an inner column re-centered.
  if (nodeRo) {
    nodeRo.disconnect()
    for (const nEl of nodeEls.values()) nodeRo.observe(nEl)
  }

  const visible = visibleNodeIds.value
  const renderedPairs = new Set<string>()
  const result: Connector[] = []

  // ── Main graph edges (payload.edges) ───────────────────────────
  for (const edge of props.payload.edges) {
    if (!visible.has(edge.fromId) || !visible.has(edge.toId)) continue
    const fe = nodeEls.get(edge.fromId)
    const te = nodeEls.get(edge.toId)
    if (!fe || !te) continue

    const pairKey = `${edge.fromId}::${edge.toId}`
    if (renderedPairs.has(pairKey)) continue
    renderedPairs.add(pairKey)

    const c = buildConnector(edge, fe, te, cRect, scrollX, scrollY, props.selectedId)
    if (c) result.push(c)
  }

  // ── Column-level edges ─────────────────────────────────────────
  for (const colEdge of columnRenderEdges.value) {
    const fe = nodeEls.get(colEdge.fromDomId)
    const te = nodeEls.get(colEdge.toDomId)
    if (!fe || !te) continue

    const c = buildColumnConnector(
      colEdge,
      fe,
      te,
      cRect,
      scrollX,
      scrollY,
      props.selectedId,
      selectedColumnNodeId.value,
    )
    if (c) result.push(c)
  }

  connectors.value = result
}

// ═══════════════════════════════════════════════════════════════════════
//  EDGE RECOMPUTE SCHEDULING (robust to CSS transitions & scroll)
// ═══════════════════════════════════════════════════════════════════════
//
// The original implementation scheduled a single `nextTick(recompute)`
// after each state change. That captures the DOM mid-flight because
// Vue's <Transition> animates `max-height` over 220–280 ms — so arrows
// got pinned to pre-transition positions and ended up pointing at empty
// space after expand/collapse (the user-reported bug).
//
// Fix: coalesce recomputes into `requestAnimationFrame`, and whenever a
// state change *could* start a CSS transition, keep recomputing every
// frame until a deadline (rafDeadline) that comfortably exceeds the
// longest transition duration. Also listen for scroll + transitionend
// + ResizeObserver (canvas + per-node) so the arrows always track.

let rafId: number | null = null
let rafDeadline = 0

function rafTick() {
  rafId = null
  recompute()
  if (performance.now() < rafDeadline) {
    rafId = requestAnimationFrame(rafTick)
  }
}

/** Coalesced single-frame recompute. */
function recomputeSoon() {
  if (rafId != null) return
  rafId = requestAnimationFrame(rafTick)
}

/**
 * Recompute on every animation frame for at least `ms` milliseconds.
 * Used after any interaction that may kick off a CSS transition so the
 * arrows track the animating layout smoothly and land on the correct
 * final positions when the transition settles.
 */
function recomputeForWindow(ms: number) {
  rafDeadline = Math.max(rafDeadline, performance.now() + ms)
  recomputeSoon()
}

let ro: ResizeObserver | null = null
let nodeRo: ResizeObserver | null = null
let scrollListener: (() => void) | null = null
let transitionEndListener: ((e: TransitionEvent) => void) | null = null

onMounted(() => {
  recomputeSoon()
  const el = graphRef.value
  if (!el) return

  // 1. Canvas-level resize (window resize, font loading, layout shift
  //    from ancestors) — triggers a single-frame recompute.
  ro = new ResizeObserver(() => recomputeSoon())
  ro.observe(el)

  // 2. Per-node resize observer — (re)installed inside recompute so it
  //    always targets the currently-rendered [data-node-id] elements.
  //    Catches cases where only a single card/chip resizes (e.g. late
  //    data arrival inside a chip) without the whole canvas changing.
  nodeRo = new ResizeObserver(() => recomputeSoon())

  // 3. Horizontal scroll inside `.flow` (overflow-x: auto). Without
  //    this, arrows slide relative to their anchor nodes when the
  //    user scrolls the canvas sideways.
  scrollListener = () => recomputeSoon()
  el.addEventListener('scroll', scrollListener, { passive: true })

  // 4. transitionend on the column/child Transition containers is the
  //    canonical "layout settled" signal. We already recompute every
  //    frame during the transition window, but this ensures one final
  //    recompute lands after the animation finishes even if timing
  //    drifts or the window is too short.
  transitionEndListener = (e: TransitionEvent) => {
    if (
      e.propertyName === 'max-height' ||
      e.propertyName === 'opacity' ||
      e.propertyName === 'transform' ||
      e.propertyName === 'height'
    ) {
      recomputeSoon()
    }
  }
  el.addEventListener('transitionend', transitionEndListener)
  el.addEventListener('transitioncancel', transitionEndListener)
})

onBeforeUnmount(() => {
  if (rafId != null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  ro?.disconnect()
  nodeRo?.disconnect()
  const el = graphRef.value
  if (el) {
    if (scrollListener) el.removeEventListener('scroll', scrollListener)
    if (transitionEndListener) {
      el.removeEventListener('transitionend', transitionEndListener)
      el.removeEventListener('transitioncancel', transitionEndListener)
    }
  }
})

watch(
  () => [
    props.payload,
    props.selectedId,
    expandVersion.value,
    colExp.version.value,
    selectedColumnNodeId.value,
  ],
  () => {
    revealedEdgeId.value = null
    // Cover the longest Vue <Transition> duration used on this view
    // (columns: 0.28s enter; children: 0.25s enter) + a safety buffer
    // for any chained layout settling that follows.
    recomputeForWindow(400)
  },
  { deep: true },
)

// Column labels for header
const columnLabels = computed(() => {
  if (!props.payload || columns.value.length === 0) return []
  const center = columns.value.findIndex(cg =>
    cg.entries.some(e => e.node.id === props.payload?.centerId)
  )
  return columns.value.map((_, i) => {
    const diff = i - center
    if (diff === 0) return 'Center'
    if (diff < 0) return `Upstream ${Math.abs(diff)}`
    return `Downstream ${diff}`
  })
})
</script>

<template>
  <div v-if="payload" class="lgv">
    <!-- Column headers -->
    <div v-if="columns.length > 1" class="lgv__headers" :style="{ '--col-count': columns.length }">
      <div
        v-for="(label, i) in columnLabels"
        :key="i"
        class="lgv__header"
        :class="{ 'lgv__header--center': label === 'Center' }"
      >
        {{ label }}
      </div>
    </div>

    <div
      ref="graphRef"
      class="flow"
      :style="{ '--col-count': columns.length || 1 }"
    >
      <!-- SVG edge overlay -->
      <svg
        v-if="connectors.length"
        class="flow__svg"
        :width="svgW"
        :height="svgH"
        aria-hidden="true"
      >
        <defs>
          <marker
            id="arrow-default"
            viewBox="0 0 10 7"
            refX="9"
            refY="3.5"
            markerWidth="8"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <polygon points="0 0, 10 3.5, 0 7" fill="#94a3b8" />
          </marker>
          <marker
            id="arrow-active"
            viewBox="0 0 10 7"
            refX="9"
            refY="3.5"
            markerWidth="8"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <polygon points="0 0, 10 3.5, 0 7" fill="#3b82f6" />
          </marker>
          <!-- Column lineage arrowheads -->
          <marker
            id="arrow-col-explicit"
            viewBox="0 0 10 7"
            refX="9"
            refY="3.5"
            markerWidth="7"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <polygon points="0 0, 10 3.5, 0 7" fill="#8b5cf6" />
          </marker>
          <marker
            id="arrow-col-inferred"
            viewBox="0 0 10 7"
            refX="9"
            refY="3.5"
            markerWidth="7"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <polygon points="0 0, 10 3.5, 0 7" fill="#f59e0b" />
          </marker>
          <marker
            id="arrow-col-active"
            viewBox="0 0 10 7"
            refX="9"
            refY="3.5"
            markerWidth="8"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <polygon points="0 0, 10 3.5, 0 7" fill="#7c3aed" />
          </marker>
        </defs>
        <g v-for="c in connectors" :key="c.id">
          <!-- Main graph edge -->
          <template v-if="c.category === 'main'">
            <path
              :d="c.d"
              fill="none"
              :stroke="c.active ? '#3b82f6' : '#94a3b8'"
              :stroke-width="c.active ? 2.25 : 1.5"
              :marker-end="c.active ? 'url(#arrow-active)' : 'url(#arrow-default)'"
              :opacity="c.active ? 1 : 0.72"
              class="flow__edge-path"
              :class="{ 'flow__edge-path--active': c.active }"
            />
          </template>

          <!-- Column-to-column / dist-to-column edge -->
          <template v-else>
            <path
              :d="c.d"
              fill="none"
              :stroke="c.active
                ? '#7c3aed'
                : c.colType === 'inferred' ? '#f59e0b' : '#8b5cf6'"
              :stroke-width="c.active ? 1.8 : 1.1"
              :stroke-dasharray="c.colType === 'inferred' ? '4 3' : 'none'"
              :marker-end="c.active
                ? 'url(#arrow-col-active)'
                : c.colType === 'inferred'
                  ? 'url(#arrow-col-inferred)'
                  : 'url(#arrow-col-explicit)'"
              :opacity="c.active ? 1 : (c.category === 'dist-to-col' ? 0.45 : 0.6)"
              class="flow__edge-path flow__edge-path--column"
            />
          </template>

          <!-- Hit area for click -->
          <path
            :d="c.d"
            fill="none"
            stroke="transparent"
            stroke-width="18"
            class="flow__edge-hitarea"
            @click.stop="onEdgeClick(c.id)"
          />
          <circle
            v-if="!shouldShowLabel(c)"
            :cx="c.mx"
            :cy="c.my"
            :r="c.active ? 5 : 3.5"
            :fill="c.active
              ? '#3b82f6'
              : c.category === 'main'
                ? '#94a3b8'
                : c.colType === 'inferred' ? '#f59e0b' : '#8b5cf6'"
            :opacity="c.active ? 0.85 : (c.category === 'main' ? 0.4 : 0.55)"
            class="flow__edge-dot"
            @click.stop="onEdgeClick(c.id)"
          >
            <title>Click to see edge type</title>
          </circle>
        </g>
      </svg>

      <!-- Edge label tooltips -->
      <div
        v-for="c in connectors"
        :key="'tip-' + c.id"
        v-show="shouldShowLabel(c) && c.label"
        class="flow__edge-tooltip"
        :class="{
          'flow__edge-tooltip--active': c.active,
          'flow__edge-tooltip--column': c.category !== 'main',
          'flow__edge-tooltip--inferred': c.colType === 'inferred',
        }"
        :style="{
          left: c.mx + 'px',
          top: (c.my - 18) + 'px',
        }"
      >
        <span class="flow__edge-tooltip-text">{{ c.label }}</span>
        <button
          v-if="revealedEdgeId === c.id"
          type="button"
          class="flow__edge-tooltip-close"
          @click.stop="dismissEdgeTooltip"
        >&times;</button>
      </div>

      <!-- Columns -->
      <div
        v-for="cg in columns"
        :key="cg.col"
        class="col"
      >
        <div class="col__nodes">
          <div
            v-for="entry in cg.entries"
            :key="entry.node.id"
            class="col__group"
          >
            <!-- Top-level entry card -->
            <div :data-node-id="entry.node.id" class="col__card">
              <GraphNodeCard
                :node="entry.node"
                :selected="entry.node.id === selectedId"
                :child-count="entry.children.length || (isColumnExpandable(entry.node) ? knownColumnCount(entry.node.id) : null)"
                :expanded="entry.children.length > 0
                  ? expandedIds.has(entry.node.id)
                  : colExp.isExpanded(entry.node.id)"
                :expandable="entry.children.length > 0 || isColumnExpandable(entry.node)"
                :expand-loading="isColumnExpandable(entry.node) && colExp.isLoading(entry.node.id)"
                :expand-kind="entry.children.length > 0 ? 'children' : 'columns'"
                @select="emit('select', $event)"
                @toggle-expand="entry.children.length > 0
                  ? toggleExpand(entry.node.id)
                  : toggleColumnExpand(entry.node.id)"
              />
            </div>

            <!-- Column chips for a TOP-LEVEL distribution -->
            <Transition name="columns">
              <div
                v-if="isColumnExpandable(entry.node) && colExp.isExpanded(entry.node.id)"
                class="col__columns"
                :aria-label="`Columns for ${entry.node.label}`"
              >
                <div class="col__columns-header">
                  <span class="col__columns-spine" aria-hidden="true"></span>
                  <span class="col__columns-title">Columns</span>
                  <span
                    v-if="!colExp.isLoading(entry.node.id)"
                    class="col__columns-count"
                  >{{ colExp.getColumns(entry.node.id).length }}</span>
                </div>

                <div v-if="colExp.isLoading(entry.node.id)" class="col__columns-state col__columns-state--loading">
                  <span class="col__columns-spinner" aria-hidden="true"></span>
                  Loading columns…
                </div>

                <div v-else-if="colExp.getError(entry.node.id)" class="col__columns-state col__columns-state--error">
                  {{ colExp.getError(entry.node.id) }}
                </div>

                <div v-else-if="colExp.getColumns(entry.node.id).length === 0" class="col__columns-state">
                  No columns defined for this distribution.
                </div>

                <div v-else class="col__columns-list">
                  <div
                    v-for="col in colExp.getColumns(entry.node.id)"
                    :key="col.ddepId || col.path"
                    :data-node-id="buildColumnNodeId(entry.node.id, col)"
                    class="col__column"
                  >
                    <GraphColumnChip
                      :column="col"
                      :column-node-id="buildColumnNodeId(entry.node.id, col)"
                      :selected="selectedColumnNodeId === buildColumnNodeId(entry.node.id, col)"
                      :has-upstream="chipMetaFor(buildColumnNodeId(entry.node.id, col)).hasUpstream"
                      :upstream-is-inferred="chipMetaFor(buildColumnNodeId(entry.node.id, col)).upstreamIsInferred"
                      @select="onColumnSelect"
                    />
                  </div>
                </div>
              </div>
            </Transition>

            <!-- DATASET children (distributions) -->
            <Transition name="children">
              <div
                v-if="entry.children.length > 0 && expandedIds.has(entry.node.id)"
                class="col__children"
              >
                <div
                  v-for="child in entry.children"
                  :key="child.id"
                  class="col__child-group"
                >
                  <div
                    :data-node-id="child.id"
                    class="col__child-card"
                  >
                    <GraphNodeCard
                      :node="child"
                      :selected="child.id === selectedId"
                      :child-count="isColumnExpandable(child) ? knownColumnCount(child.id) : null"
                      :expanded="colExp.isExpanded(child.id)"
                      :expandable="isColumnExpandable(child)"
                      :expand-loading="isColumnExpandable(child) && colExp.isLoading(child.id)"
                      :expand-kind="'columns'"
                      @select="emit('select', $event)"
                      @toggle-expand="toggleColumnExpand(child.id)"
                    />
                  </div>

                  <!-- Column chips for a CHILD distribution (nested under a dataset) -->
                  <Transition name="columns">
                    <div
                      v-if="isColumnExpandable(child) && colExp.isExpanded(child.id)"
                      class="col__columns col__columns--nested"
                      :aria-label="`Columns for ${child.label}`"
                    >
                      <div class="col__columns-header">
                        <span class="col__columns-spine" aria-hidden="true"></span>
                        <span class="col__columns-title">Columns</span>
                        <span
                          v-if="!colExp.isLoading(child.id)"
                          class="col__columns-count"
                        >{{ colExp.getColumns(child.id).length }}</span>
                      </div>

                      <div v-if="colExp.isLoading(child.id)" class="col__columns-state col__columns-state--loading">
                        <span class="col__columns-spinner" aria-hidden="true"></span>
                        Loading columns…
                      </div>
                      <div v-else-if="colExp.getError(child.id)" class="col__columns-state col__columns-state--error">
                        {{ colExp.getError(child.id) }}
                      </div>
                      <div v-else-if="colExp.getColumns(child.id).length === 0" class="col__columns-state">
                        No columns defined for this distribution.
                      </div>
                      <div v-else class="col__columns-list">
                        <div
                          v-for="col in colExp.getColumns(child.id)"
                          :key="col.ddepId || col.path"
                          :data-node-id="buildColumnNodeId(child.id, col)"
                          class="col__column"
                        >
                          <GraphColumnChip
                            :column="col"
                            :column-node-id="buildColumnNodeId(child.id, col)"
                            :selected="selectedColumnNodeId === buildColumnNodeId(child.id, col)"
                            :has-upstream="chipMetaFor(buildColumnNodeId(child.id, col)).hasUpstream"
                            :upstream-is-inferred="chipMetaFor(buildColumnNodeId(child.id, col)).upstreamIsInferred"
                            @select="onColumnSelect"
                          />
                        </div>
                      </div>
                    </div>
                  </Transition>
                </div>
              </div>
            </Transition>
          </div>
        </div>
      </div>
    </div>

    <!-- Warnings -->
    <section v-if="payload.warnings.length > 0" class="warn-section">
      <details>
        <summary class="warn-summary">
          {{ payload.warnings.length }} warning{{ payload.warnings.length === 1 ? '' : 's' }}
        </summary>
        <ul class="warn-list">
          <li v-for="(w, i) in payload.warnings" :key="i">{{ w.message }}</li>
        </ul>
      </details>
    </section>
  </div>
</template>

<style scoped>
.lgv {
  display: flex;
  flex-direction: column;
  gap: 0;
}

/* ── Column headers ──────────────────────────────── */
/*
 * Header track widths and gaps are kept identical to the `.flow` grid
 * below so the headers stay perfectly aligned with their columns.
 */

.lgv__headers {
  display: grid;
  grid-template-columns: repeat(var(--col-count, 1), minmax(14rem, 1fr));
  gap: 0 5rem;
  padding: 0 0.75rem;
  margin-bottom: 0.4rem;
}

.lgv__header {
  font-size: 0.625rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: #94a3b8;
  text-align: center;
  padding: 0.35rem 0;
  border-bottom: 1px solid #e2e8f0;
}

.lgv__header--center {
  color: #3b82f6;
  border-bottom-color: #93c5fd;
}

/* ── Flow canvas ─────────────────────────────────── */
/*
 * Marquez-style polished lineage canvas:
 *   - layered left-to-right grid with even column tracks
 *   - subtle dotted grid background (faint, never dominating the data)
 *   - each column's nodes are vertically centered so adjacent columns
 *     share a common visual axis — this is what makes orthogonal
 *     elbow edges look symmetrical and calm instead of spaghetti.
 */

.flow {
  display: grid;
  grid-template-columns: repeat(var(--col-count, 1), minmax(14rem, 1fr));
  gap: 0 5rem;
  align-items: stretch;
  position: relative;
  padding: 2rem 0.75rem;
  overflow-x: auto;
  min-height: 18rem;
  background-color: #fafbfc;
  background-image:
    radial-gradient(circle at center, #cbd5e1 0.8px, transparent 0.8px);
  background-size: 14px 14px;
  background-position: 0 0;
  border: 1px solid #eef1f5;
  border-radius: 12px;
}

.flow__svg {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  z-index: 0;
}

.flow__edge-path {
  transition: stroke 0.2s, stroke-width 0.2s, opacity 0.2s;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.flow__edge-path--column {
  /* Slight extra smoothing for column lines */
  stroke-linecap: round;
}

.flow__edge-hitarea {
  pointer-events: stroke;
  cursor: pointer;
}

.flow__edge-dot {
  pointer-events: auto;
  cursor: pointer;
  transition: opacity 0.2s, r 0.2s;
}

.flow__edge-dot:hover {
  opacity: 1 !important;
}

/* ── Edge tooltips ───────────────────────────────── */

.flow__edge-tooltip {
  position: absolute;
  z-index: 10;
  transform: translate(-50%, -100%);
  display: flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.3rem 0.6rem;
  border-radius: 8px;
  background: #fff;
  border: 1px solid #cbd5e1;
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.12);
  white-space: nowrap;
  pointer-events: auto;
  animation: tooltip-in 0.15s ease-out;
}

@keyframes tooltip-in {
  from { opacity: 0; transform: translate(-50%, -100%) translateY(4px); }
  to { opacity: 1; transform: translate(-50%, -100%) translateY(0); }
}

.flow__edge-tooltip--active {
  background: #eff6ff;
  border-color: #93c5fd;
}

.flow__edge-tooltip--column {
  background: #f5f3ff;
  border-color: #c4b5fd;
}

.flow__edge-tooltip--column.flow__edge-tooltip--active {
  background: #ede9fe;
  border-color: #8b5cf6;
}

.flow__edge-tooltip--inferred {
  background: #fffbeb;
  border-color: #fde68a;
}

.flow__edge-tooltip-text {
  font-family: ui-monospace, monospace;
  font-size: 0.6875rem;
  font-weight: 600;
  color: #475569;
  line-height: 1;
}

.flow__edge-tooltip--active .flow__edge-tooltip-text {
  color: #1d4ed8;
}

.flow__edge-tooltip--column .flow__edge-tooltip-text {
  color: #6d28d9;
}

.flow__edge-tooltip--column.flow__edge-tooltip--active .flow__edge-tooltip-text {
  color: #5b21b6;
}

.flow__edge-tooltip--inferred .flow__edge-tooltip-text {
  color: #92400e;
}

.flow__edge-tooltip-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.1rem;
  height: 1.1rem;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: #e2e8f0;
  color: #64748b;
  font-size: 0.75rem;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
}

.flow__edge-tooltip-close:hover {
  background: #cbd5e1;
  color: #0f172a;
}

/* ── Columns ─────────────────────────────────────── */
/*
 * Each column is a flex column that centers its nodes vertically within
 * the stretched grid cell. With all columns sharing the same height and
 * each centering its own stack, sibling rows across columns end up on
 * approximately the same Y axis → orthogonal elbows become short and
 * visually parallel instead of spidery.
 */

.col {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 14rem;
}

.col__nodes {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.col__group {
  display: flex;
  flex-direction: column;
}

.col__card {
  position: relative;
}

.col__children {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding-left: 1rem;
  margin-left: 0.75rem;
  margin-top: 0.5rem;
  border-left: 2px solid #ede9fe;
}

.col__child-group {
  display: flex;
  flex-direction: column;
}

.col__child-card {
  position: relative;
}

/* ── Expanded column chips ───────────────────────── */

.col__columns {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  margin-top: 0.4rem;
  margin-left: 0.65rem;
  padding: 0.55rem 0.55rem 0.55rem 0.85rem;
  background: linear-gradient(180deg, #faf8ff 0%, #f5f3ff 100%);
  border: 1px solid #ede9fe;
  border-left: 2.5px solid #c4b5fd;
  border-radius: 10px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.6);
}

.col__columns--nested {
  margin-top: 0.35rem;
  margin-left: 0.35rem;
  padding: 0.45rem 0.45rem 0.45rem 0.7rem;
}

.col__columns-header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0 0.15rem 0.25rem;
  margin-bottom: 0.15rem;
  border-bottom: 1px dashed #ddd6fe;
}

.col__columns-spine {
  width: 8px;
  height: 8px;
  border-radius: 2px;
  background: linear-gradient(135deg, #a78bfa 0%, #7c3aed 100%);
  flex-shrink: 0;
}

.col__columns-title {
  font-size: 0.62rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #6d28d9;
  flex: 1;
}

.col__columns-count {
  font-size: 0.62rem;
  font-weight: 700;
  color: #7c3aed;
  background: #ede9fe;
  padding: 0.08rem 0.4rem;
  border-radius: 4px;
  line-height: 1;
}

.col__columns-state {
  padding: 0.45rem 0.2rem;
  font-size: 0.72rem;
  color: #64748b;
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.col__columns-state--loading {
  color: #7c3aed;
}

.col__columns-state--error {
  color: #b91c1c;
}

.col__columns-spinner {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1.5px solid #a78bfa;
  border-right-color: transparent;
  animation: col-spin 0.8s linear infinite;
}

@keyframes col-spin {
  to { transform: rotate(360deg); }
}

.col__columns-list {
  display: flex;
  flex-direction: column;
  gap: 0.28rem;
}

.col__column {
  position: relative;
}

/* ── Transitions ─────────────────────────────────── */

.children-enter-active {
  transition: all 0.25s ease-out;
}

.children-leave-active {
  transition: all 0.15s ease-in;
}

.children-enter-from,
.children-leave-to {
  opacity: 0;
  transform: translateY(-8px);
  max-height: 0;
}

.columns-enter-active {
  transition: opacity 0.22s ease-out, transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), max-height 0.28s ease-out;
  overflow: hidden;
}

.columns-leave-active {
  transition: opacity 0.14s ease-in, transform 0.14s ease-in, max-height 0.18s ease-in;
  overflow: hidden;
}

.columns-enter-from,
.columns-leave-to {
  opacity: 0;
  transform: translateY(-6px) scaleY(0.94);
  transform-origin: top center;
  max-height: 0;
}

.columns-enter-to,
.columns-leave-from {
  max-height: 60rem;
}

/* ── Warnings ────────────────────────────────────── */

.warn-section {
  margin-top: 0.75rem;
  padding: 0.55rem 0.75rem;
  border-radius: 8px;
  background: #fffbeb;
  border: 1px solid #fde68a;
}

.warn-summary {
  cursor: pointer;
  font-size: 0.75rem;
  font-weight: 600;
  color: #92400e;
  user-select: none;
}

.warn-list {
  margin: 0.35rem 0 0;
  padding-left: 1.2rem;
  font-size: 0.78rem;
  color: #92400e;
  line-height: 1.45;
}
</style>

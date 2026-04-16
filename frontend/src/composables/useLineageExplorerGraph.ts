import { computed, onMounted, ref, watch } from 'vue'
import { useAsyncResource } from '@/composables/useAsyncResource'
import { useLineageContext } from '@/composables/useLineageContext'
import { adaptLineageGraphResponse } from '@/lib/lineageGraphAdaptDataset'
import { fetchLineageGraph } from '@/services/lineageApi'
import { searchEntities } from '@/services/entityApi'
import type { EntitySummaryDto, EntityType } from '@/types/entity'
import type { LineageLayer } from '@/types/lineage'
import type { GraphRenderPayload, GraphRenderNode } from '@/types/graphRenderModel'

/**
 * Lineage Explorer composable — click-to-recenter exploration model.
 *
 * Interaction model:
 *   1. User searches → picked entity becomes the initial center
 *   2. Initial graph shows first-level neighborhood around that center
 *   3. Clicking ANY visible DATASET or DISTRIBUTION node recenters the
 *      graph around that clicked node, revealing its full neighborhood
 *      (including connections that were hidden by the previous center)
 *   4. A history stack records every prior center so the user can
 *      step back with `goBack()` or jump via the breadcrumb trail
 *
 * Notes:
 *   - DATAELEMENT / FIELD / COLUMN nodes do NOT recenter the graph
 *     (backend `layer` only supports DATASET | DISTRIBUTION); clicking
 *     them opens the detail drawer as before
 *   - Clicking the currently-centered node opens the drawer without
 *     reloading the graph
 *   - Clicking an unresolved/ghost node opens the drawer without
 *     recentering (no data to fetch)
 */

export interface CenterHistoryEntry {
  id: string
  type: EntityType
  label: string
}

export function useLineageExplorerGraph() {
  const {
    center,
    centerType,
    direction,
    degree,
    centerLabel,
  } = useLineageContext()

  const selectedNodeId = ref<string | null>(null)

  // ── Navigation history (breadcrumb + back) ───────────────────────
  const centerHistory = ref<CenterHistoryEntry[]>([])

  function layerForType(t: EntityType): LineageLayer {
    return t === 'DISTRIBUTION' ? 'DISTRIBUTION' : 'DATASET'
  }

  const {
    data: graphData,
    loading: graphLoading,
    error: graphError,
    errorStatus: graphErrorStatus,
    execute: loadGraph,
  } = useAsyncResource(
    () =>
      fetchLineageGraph({
        center: center.value,
        direction: direction.value,
        degree: degree.value,
        layer: layerForType(centerType.value),
      }),
    { immediate: false }
  )

  // ── Search: on-demand with server-side filtering ──────────────────

  const centerOptions = ref<EntitySummaryDto[]>([])
  const searchLoading = ref(false)
  const userIsSearching = ref(false)
  let searchGen = 0

  async function doSearch(q: string) {
    const gen = ++searchGen
    searchLoading.value = true
    try {
      const result = await searchEntities({ q, limit: 50 })
      if (gen !== searchGen) return
      const map = new Map(result.results.map(e => [e.id, e]))

      if (center.value && !map.has(center.value)) {
        map.set(center.value, {
          id: center.value,
          type: centerType.value,
          name: center.value,
          exists: true,
          owner: null,
          platform: null,
          parentId: null,
        })
      }
      centerOptions.value = [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
    } catch (err) {
      console.error('[explorer] Search error:', err)
    } finally {
      if (gen === searchGen) searchLoading.value = false
    }
  }

  let debounceTimer: ReturnType<typeof setTimeout> | null = null
  function searchDebounced(q: string) {
    if (debounceTimer) clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => doSearch(q), 250)
  }

  function onSearchInput(q: string) {
    userIsSearching.value = true
    searchDebounced(q)
  }

  function onSearchBlur() {
    userIsSearching.value = false
  }

  const graphRenderPayload = computed((): GraphRenderPayload | null =>
    graphData.value ? adaptLineageGraphResponse(graphData.value) : null
  )

  // Keep shared centerLabel in sync with the current graph or search options
  watch([graphRenderPayload, () => centerOptions.value, center], () => {
    const p = graphRenderPayload.value
    if (p) {
      const cn = p.nodes.find((n) => n.id === center.value)
      if (cn) { centerLabel.value = cn.label; return }
    }
    const opt = centerOptions.value.find((e) => e.id === center.value)
    centerLabel.value = opt?.name ?? null
  })

  const selectedRenderNode = computed((): GraphRenderNode | null => {
    const p = graphRenderPayload.value
    const id = selectedNodeId.value
    if (!p || !id) return null
    return p.nodes.find((n) => n.id === id) ?? null
  })

  const isEmptyGraph = computed(() => {
    const p = graphRenderPayload.value
    if (!p) return false
    return p.edges.length === 0
  })

  onMounted(() => {
    void doSearch('')
    if (center.value) {
      void loadGraph()
    }
  })

  // Auto-select first dataset only on cold start (no center, not searching)
  watch(centerOptions, (opts) => {
    if (center.value) return
    if (userIsSearching.value) return
    const first = opts.find((e) => e.type === 'DATASET') ?? opts[0]
    if (first) {
      center.value = first.id
      centerType.value = first.type
    }
  })

  // ── Reload graph whenever center / centerType / direction / degree changes ──
  //
  // NOTE: We intentionally do NOT clear selectedNodeId here anymore.
  // When the user clicks a node to recenter, selectedNodeId must stay
  // set to that clicked id so the drawer continues showing details for
  // the newly-centered node. The `graphData` watcher below handles
  // cleanup if the selected node is somehow not in the reloaded graph.
  //
  // centerType is watched so the correct `layer` (DATASET | DISTRIBUTION)
  // is passed when recentering across entity types. Vue batches
  // simultaneous ref updates in `selectNode` / `selectCenter` so the
  // watcher fires only once per navigation.
  watch([center, centerType, direction, degree], () => {
    if (center.value) {
      void loadGraph()
    }
  })

  // If the selected node no longer exists in the reloaded graph, clear it
  watch(graphData, (g) => {
    if (!g) return
    if (selectedNodeId.value && !g.nodes.some((n) => n.id === selectedNodeId.value)) {
      selectedNodeId.value = null
    }
  })

  // ── Navigation primitives ────────────────────────────────────────

  function pushCurrentToHistory() {
    if (!center.value) return
    // Resolve the most accurate label available for the current center
    // (payload node > search option > reactive centerLabel > raw id)
    const payload = graphRenderPayload.value
    const node = payload?.nodes.find((n) => n.id === center.value)
    const opt = centerOptions.value.find((o) => o.id === center.value)
    const label = node?.label ?? opt?.name ?? centerLabel.value ?? center.value
    centerHistory.value = [
      ...centerHistory.value,
      { id: center.value, type: centerType.value, label },
    ]
  }

  /**
   * Pick a new center from the toolbar search.
   * Starts a fresh exploration — resets history and closes the drawer.
   */
  function selectCenter(id: string, type: EntityType) {
    userIsSearching.value = false
    if (id === center.value && type === centerType.value) return
    centerHistory.value = []
    selectedNodeId.value = null
    center.value = id
    centerType.value = type
  }

  /**
   * Click handler for any node in the graph.
   *
   * Behaviour:
   *   - Always opens the detail drawer (selectedNodeId = id)
   *   - If the node is a DATASET or DISTRIBUTION that is NOT already
   *     the current center AND exists in the registry, the graph is
   *     recentered around it (the previous center is pushed to history)
   *   - For non-navigable node kinds (DATAELEMENT, FIELD, COLUMN) the
   *     drawer opens without recentering
   */
  function selectNode(id: string) {
    // Always open the drawer for the clicked node
    selectedNodeId.value = id

    // Clicking the current center → drawer only, no reload
    if (id === center.value) return

    const payload = graphRenderPayload.value
    const node = payload?.nodes.find((n) => n.id === id)
    if (!node) return

    // Don't recenter on unresolved/ghost nodes — nothing to fetch
    if (!node.exists) return

    // Only DATASET / DISTRIBUTION nodes can be recentered
    // (backend `/lineage/graph` layer parameter only supports these two)
    let newType: EntityType | null = null
    if (node.entityKind === 'DATASET') newType = 'DATASET'
    else if (node.entityKind === 'DISTRIBUTION') newType = 'DISTRIBUTION'

    if (!newType) return

    // Push previous center to history so the user can go back
    pushCurrentToHistory()

    // Recenter — this triggers the watcher above, which calls loadGraph()
    center.value = id
    centerType.value = newType
  }

  /**
   * Step back to the previously-explored center.
   */
  function goBack() {
    const history = centerHistory.value
    if (history.length === 0) return
    const prev = history[history.length - 1]
    centerHistory.value = history.slice(0, -1)
    selectedNodeId.value = prev.id
    center.value = prev.id
    centerType.value = prev.type
  }

  /**
   * Jump back to an arbitrary point in the exploration trail.
   * Truncates history up to (but not including) the target index.
   */
  function jumpToHistoryIndex(index: number) {
    const history = centerHistory.value
    if (index < 0 || index >= history.length) return
    const target = history[index]
    centerHistory.value = history.slice(0, index)
    selectedNodeId.value = target.id
    center.value = target.id
    centerType.value = target.type
  }

  const canGoBack = computed(() => centerHistory.value.length > 0)

  function refresh() {
    void doSearch('')
    void loadGraph()
  }

  return {
    // State
    center,
    centerType,
    direction,
    degree,
    selectedNodeId,
    graphData,
    graphLoading,
    graphError,
    graphErrorStatus,
    centerOptions,
    searchLoading,
    optionsLoading: searchLoading,
    graphRenderPayload,
    selectedRenderNode,
    isEmptyGraph,

    // Navigation history
    centerHistory,
    canGoBack,

    // Actions
    selectCenter,
    selectNode,
    goBack,
    jumpToHistoryIndex,
    refresh,
    loadGraph,
    onSearchInput,
    onSearchBlur,
    searchOnDemand: onSearchInput,
  }
}

import { ref } from 'vue'
import { fetchColumnLineageDetail } from '@/services/lineageApi'
import { ApiError } from '@/services/apiClient'
import type {
  ColumnLineageDetailResponse,
  ColumnDetailEntry,
  ColumnLineageEdge,
} from '@/types/columnLineageDetail'

/**
 * Column-expansion state for DISTRIBUTION nodes on the main lineage graph.
 *
 * The main lineage graph now supports a second level of expansion:
 *   DATASET → DISTRIBUTION (handled by LineageGraphView's existing expansion)
 *   DISTRIBUTION → COLUMNS  (handled by THIS composable)
 *
 * For every distribution the user expands:
 *   1. We lazily call GET /lineage/column-detail?distributionId=<id>
 *   2. Both column definitions AND column-level lineage edges are cached
 *      for the lifetime of the current graph session
 *   3. The caller (LineageGraphView) renders column chips under the
 *      expanded distribution and draws SVG column-to-column / dist-to-
 *      column connectors
 *
 * Call `reset()` whenever the graph's center / payload changes so we
 * don't leak stale column data across navigations.
 */
export function useDistributionColumnExpansion() {
  const expandedIds = ref<Set<string>>(new Set())
  const dataByDist = ref<Map<string, ColumnLineageDetailResponse>>(new Map())
  const loadingIds = ref<Set<string>>(new Set())
  const errorByDist = ref<Map<string, string>>(new Map())

  /** Bumps on any state change — LineageGraphView watches this to re-run its SVG layout. */
  const version = ref(0)

  async function ensureLoaded(distId: string): Promise<void> {
    if (dataByDist.value.has(distId) || loadingIds.value.has(distId)) return

    const nextLoading = new Set(loadingIds.value)
    nextLoading.add(distId)
    loadingIds.value = nextLoading
    version.value++

    try {
      const data = await fetchColumnLineageDetail({
        distributionId: distId,
        includeInferred: true,
      })
      const nextData = new Map(dataByDist.value)
      nextData.set(distId, data)
      dataByDist.value = nextData

      if (errorByDist.value.has(distId)) {
        const nextErr = new Map(errorByDist.value)
        nextErr.delete(distId)
        errorByDist.value = nextErr
      }
    } catch (e) {
      const msg =
        e instanceof ApiError
          ? e.message
          : e instanceof Error
          ? e.message
          : 'Failed to load columns'
      const nextErr = new Map(errorByDist.value)
      nextErr.set(distId, msg)
      errorByDist.value = nextErr
    } finally {
      const next = new Set(loadingIds.value)
      next.delete(distId)
      loadingIds.value = next
      version.value++
    }
  }

  async function toggle(distId: string): Promise<void> {
    const next = new Set(expandedIds.value)
    if (next.has(distId)) {
      next.delete(distId)
      expandedIds.value = next
      version.value++
      return
    }
    next.add(distId)
    expandedIds.value = next
    version.value++
    // Fire-and-forget; component reactivity picks up on resolve via version bump
    void ensureLoaded(distId)
  }

  function collapseAll(): void {
    if (expandedIds.value.size === 0) return
    expandedIds.value = new Set()
    version.value++
  }

  function reset(): void {
    expandedIds.value = new Set()
    dataByDist.value = new Map()
    loadingIds.value = new Set()
    errorByDist.value = new Map()
    version.value++
  }

  function isExpanded(distId: string): boolean {
    return expandedIds.value.has(distId)
  }

  function isLoading(distId: string): boolean {
    return loadingIds.value.has(distId)
  }

  function getData(distId: string): ColumnLineageDetailResponse | null {
    return dataByDist.value.get(distId) ?? null
  }

  function getError(distId: string): string | null {
    return errorByDist.value.get(distId) ?? null
  }

  function getColumns(distId: string): ColumnDetailEntry[] {
    return dataByDist.value.get(distId)?.columns ?? []
  }

  function getEdges(distId: string): ColumnLineageEdge[] {
    return dataByDist.value.get(distId)?.edges ?? []
  }

  /** Total explicit + inferred lineage edges known for this distribution (incoming). */
  function getEdgeCount(distId: string): number {
    return dataByDist.value.get(distId)?.edges.length ?? 0
  }

  return {
    expandedIds,
    version,
    toggle,
    collapseAll,
    reset,
    isExpanded,
    isLoading,
    getData,
    getError,
    getColumns,
    getEdges,
    getEdgeCount,
  }
}

/**
 * Build a synthetic graph-node ID for a column chip so it can participate
 * in the same SVG connector routing as real graph nodes.
 */
export function buildColumnNodeId(distId: string, col: ColumnDetailEntry): string {
  return `${distId}::col::${col.ddepId || col.path}`
}

/**
 * Build a synthetic ID using raw path/ddepId fragments. Used when we only
 * have the edge's source fields (not a full ColumnDetailEntry).
 */
export function buildColumnNodeIdFromRef(
  distId: string,
  pathId: string | null | undefined,
  logicalPath: string | null | undefined,
): string {
  return `${distId}::col::${pathId || logicalPath || ''}`
}

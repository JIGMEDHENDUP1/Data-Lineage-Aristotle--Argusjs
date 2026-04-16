import { ref, watch } from 'vue'
import { ApiError } from '@/services/apiClient'
import { getEntityById } from '@/services/entityApi'
import type { EntityDetailDto } from '@/types/entity'
import type { GraphRenderNode } from '@/types/graphRenderModel'
import type { LineageNodeEnrichmentState } from '@/types/lineageNodeDetails'
import type { Ref } from 'vue'

/**
 * Lazy registry enrichment for graph node details (datasets and distributions).
 */
export function useLineageNodeEntityDetail(selectedNode: Ref<GraphRenderNode | null>) {
  const detail = ref<EntityDetailDto | undefined>(undefined)
  const loading = ref(false)
  const error = ref<string | null>(null)

  watch(
    selectedNode,
    async () => {
      error.value = null
      const n = selectedNode.value
      const canFetch =
        n &&
        n.exists &&
        (n.entityKind === 'DATASET' || n.entityKind === 'DISTRIBUTION' || n.entityKind === 'DATAELEMENT')
      if (!canFetch) {
        detail.value = undefined
        loading.value = false
        return
      }
      loading.value = true
      detail.value = undefined
      try {
        detail.value = await getEntityById(n.id)
      } catch (e) {
        detail.value = undefined
        if (e instanceof ApiError) {
          error.value = e.message
        } else if (e instanceof Error) {
          error.value = e.message
        } else {
          error.value = 'Could not load entity'
        }
      } finally {
        loading.value = false
      }
    },
    { immediate: true }
  )

  /** Read inside `computed()` so node details stay reactive to registry fetch. */
  function getEnrichmentState(): LineageNodeEnrichmentState {
    const n = selectedNode.value
    const d = detail.value
    return {
      loading: loading.value,
      error: error.value,
      description: d?.description ?? null,
      // HIERARCHY DEPTH RULE: column count is DISTRIBUTION-level metadata.
      // Datasets are the higher-level parent and must not expose column
      // counts — that would leak column-level information into the
      // dataset-centered view.
      fieldCount: n?.entityKind === 'DISTRIBUTION'
        ? (d?.fields?.length ?? null)
        : null,
    }
  }

  return { detail, loading, error, getEnrichmentState }
}

/**
 * Composable to lazily load the full ISO/IEC 11179 semantic chain
 * for a column's linked DataElement.
 *
 * Chain: DataElement → DataElementConcept → ObjectClass + Property
 *        DataElement → ValueDomain → DataType + UnitOfMeasure
 *
 * All fetches are cached in the aristotleSemanticApi layer.
 * This composable still uses the ArgusJS client for semantic drill-down
 * when running inside an Aristotle iframe context. When running standalone,
 * it will fail gracefully and show no semantic data.
 */
import { ref, watch, type Ref } from 'vue'
import { resolveSemanticChain } from '@/services/aristotleSemanticApi'
import type { SemanticChain } from '@/types/entity'

export function useSemanticDetail(dataElementId: Ref<string | null>) {
  const chain = ref<SemanticChain | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  watch(dataElementId, async (deId) => {
    chain.value = null
    error.value = null

    if (!deId) {
      loading.value = false
      return
    }

    loading.value = true
    try {
      chain.value = await resolveSemanticChain(deId)
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to load semantic metadata'
      console.error('[semantic] Failed to resolve chain for', deId, err)
    } finally {
      loading.value = false
    }
  }, { immediate: true })

  return { chain, loading, error }
}

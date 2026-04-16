import { computed, onMounted, ref, watch } from 'vue'
import { useAsyncResource } from '@/composables/useAsyncResource'
import { useLineageContext } from '@/composables/useLineageContext'
import { fetchImpactAnalysis } from '@/services/lineageApi'
import type { LineageDegreeParam } from '@/services/lineageApi'
import { searchEntities } from '@/services/entityApi'
import type { EntitySummaryDto } from '@/types/entity'
import type { ImpactDirection, ImpactRowDto } from '@/types/lineage'

const IMPACT_PAGE_SIZE = 200

/**
 * Impact Analysis composable.
 * All requests route through the BFF.
 */
export function useImpactAnalysis() {
  const lineageCtx = useLineageContext()

  const center = ref(lineageCtx.center.value || '')
  const direction = ref<ImpactDirection>('DOWNSTREAM')
  const degree = ref<LineageDegreeParam>('3PLUS')
  const filterQuery = ref('')

  const {
    data: impactData,
    loading: impactLoading,
    error: impactError,
    errorStatus: impactErrorStatus,
    execute: loadImpact,
  } = useAsyncResource(
    () =>
      fetchImpactAnalysis({
        center: center.value,
        direction: direction.value,
        degree: degree.value,
        mode: 'exact',
        page: 1,
        pageSize: IMPACT_PAGE_SIZE,
      }),
    { immediate: false }
  )

  const { data: entitySearch, execute: loadEntityOptions } = useAsyncResource(
    () => searchEntities({ q: '', limit: 200 }),
    { immediate: false }
  )

  const centerOptions = computed((): EntitySummaryDto[] => {
    const rows = entitySearch.value?.results ?? []
    const map = new Map(rows.map((e) => [e.id, e]))
    if (center.value && !map.has(center.value)) {
      const stub: EntitySummaryDto = {
        id: center.value,
        type: 'DATASET',
        name: center.value,
        exists: true,
        owner: null,
        platform: null,
        parentId: null,
      }
      map.set(center.value, stub)
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
  })

  const filteredRows = computed((): ImpactRowDto[] => {
    const rows = impactData.value?.rows ?? []
    const q = filterQuery.value.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) => {
      const id = r.entity.id.toLowerCase()
      const name = r.entity.name.toLowerCase()
      const path = r.pathSummary.toLowerCase()
      const type = r.entity.type.toLowerCase()
      return id.includes(q) || name.includes(q) || path.includes(q) || type.includes(q)
    })
  })

  const impactSummary = computed(() => {
    const rows = impactData.value?.rows ?? []
    const datasets = rows.filter(r => r.entity.type === 'DATASET').length
    const distributions = rows.filter(r => r.entity.type === 'DISTRIBUTION').length
    const maxHop = rows.reduce((m, r) => Math.max(m, r.hop), 0)
    const byHop = new Map<number, number>()
    for (const r of rows) {
      byHop.set(r.hop, (byHop.get(r.hop) ?? 0) + 1)
    }
    return { total: rows.length, datasets, distributions, maxHop, byHop }
  })

  const isTruncated = computed(() => {
    const d = impactData.value
    if (!d) return false
    return d.total > d.rows.length
  })

  watch(
    () => lineageCtx.center.value,
    (lineageCenter) => {
      if (lineageCenter && lineageCenter !== center.value) {
        center.value = lineageCenter
      }
    },
    { immediate: true },
  )

  onMounted(() => {
    void loadEntityOptions()
    if (center.value) {
      void loadImpact()
    }
  })

  watch([center, direction, degree], () => {
    if (center.value) {
      void loadImpact()
    }
  })

  function refresh() {
    void loadEntityOptions()
    if (center.value) void loadImpact()
  }

  return {
    center,
    direction,
    degree,
    filterQuery,
    centerOptions,
    impactData,
    impactLoading,
    impactError,
    impactErrorStatus,
    filteredRows,
    impactSummary,
    isTruncated,
    refresh,
    loadImpact,
  }
}

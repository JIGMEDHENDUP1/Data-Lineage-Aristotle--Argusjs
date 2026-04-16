import { computed, ref, watch } from 'vue'
import { useAsyncResource } from '@/composables/useAsyncResource'
import { ApiError } from '@/services/apiClient'
import type { LineageDegreeParam } from '@/services/lineageApi'
import { fetchColumnLineage } from '@/services/lineageApi'
import { getEntityById } from '@/services/entityApi'
import type { GraphRenderNode, GraphRenderPayload } from '@/types/graphRenderModel'
import type { ColumnLineageResponse, LineageDirection } from '@/types/lineage'
import type { EntityType } from '@/types/entity'
import type { Ref } from 'vue'

/**
 * FIELD / COLUMN HIERARCHY (Aristotle model):
 *
 *   Dataset → Distribution   (structural child, via datasetdistributionpath_set)
 *   Distribution → Field     (via distributiondataelementpath_set)
 *   Field → Data Element     (semantic link via data_element reference)
 *
 * When a DATASET is selected and the graph contains child distributions,
 * the user must pick a distribution before fields are shown.
 * When a DISTRIBUTION is selected directly, fields load from its detail.
 *
 * Mock-mode fallback: if a dataset has no child distributions in the
 * graph (mock BFF may provide fields directly on datasets), fields are
 * loaded from the dataset entity detail as before.
 *
 * Column lineage (GET /lineage/column) remains mock-only and uses the
 * dataset ID + field path regardless of distribution selection.
 */
export function useLineageColumnExplorer(
  selectedNode: Ref<GraphRenderNode | null>,
  direction: Ref<LineageDirection>,
  degree: Ref<LineageDegreeParam>,
  graphPayload: Ref<GraphRenderPayload | null>,
) {
  const columnsExpanded = ref(false)
  const selectedFieldPath = ref<string | null>(null)
  const selectedDistributionId = ref<string | null>(null)

  const isDataset = computed(() => selectedNode.value?.entityKind === 'DATASET')
  const isDistribution = computed(() => selectedNode.value?.entityKind === 'DISTRIBUTION')
  const showFieldSection = computed(() => isDataset.value || isDistribution.value)

  // Child distributions of the selected dataset (from graph edges)
  const childDistributions = computed((): GraphRenderNode[] => {
    const n = selectedNode.value
    const p = graphPayload.value
    if (!n || !p || n.entityKind !== 'DATASET') return []
    const childIds = new Set<string>()
    for (const e of p.edges) {
      if (e.fromId === n.id && e.edgeKind === 'DATASET_TO_DISTRIBUTION') {
        childIds.add(e.toId)
      }
    }
    return p.nodes.filter(node => childIds.has(node.id))
  })

  const needsDistributionPick = computed(() =>
    isDataset.value && childDistributions.value.length > 0,
  )

  /** The entity whose detail provides field definitions. */
  const fieldSourceId = computed((): string | null => {
    if (isDistribution.value) return selectedNode.value?.id ?? null
    if (isDataset.value) {
      if (needsDistributionPick.value) return selectedDistributionId.value
      return selectedNode.value?.id ?? null
    }
    return null
  })

  const fieldSourceType = computed((): EntityType => {
    if (isDistribution.value) return 'DISTRIBUTION'
    if (isDataset.value && needsDistributionPick.value) return 'DISTRIBUTION'
    return 'DATASET'
  })

  /** Dataset ID for column lineage API (always the dataset, even when fields come from a distribution). */
  const datasetId = computed((): string | null => {
    if (isDataset.value) return selectedNode.value?.id ?? null
    return null
  })

  // ── Field loading ────────────────────────────────────────────────

  const {
    data: entityDetail,
    loading: fieldsLoading,
    error: fieldsError,
    errorStatus: fieldsErrorStatus,
    execute: loadFields,
  } = useAsyncResource(
    () => {
      const id = fieldSourceId.value
      if (!id) throw new Error('No field source')
      return getEntityById(id, fieldSourceType.value)
    },
    { immediate: false },
  )

  const fieldPaths = computed(() => entityDetail.value?.fields.map((f) => f.path) ?? [])

  // ── Column lineage ───────────────────────────────────────────────

  const columnData = ref<ColumnLineageResponse | undefined>(undefined)
  const columnLoading = ref(false)
  const columnError = ref<string | null>(null)
  const columnErrorStatus = ref<number | null>(null)
  let columnRequestGen = 0

  async function runColumnFetch() {
    const ds = datasetId.value
    const fp = selectedFieldPath.value
    // Column lineage API requires a dataset ID and field path
    if (!ds || !fp) {
      columnData.value = undefined
      columnError.value = null
      columnErrorStatus.value = null
      columnLoading.value = false
      return
    }
    const gen = ++columnRequestGen
    columnLoading.value = true
    columnError.value = null
    columnErrorStatus.value = null
    try {
      const res = await fetchColumnLineage({
        dataset: ds,
        fieldPath: fp,
        direction: direction.value,
        degree: degree.value,
      })
      if (gen === columnRequestGen) {
        columnData.value = res
      }
    } catch (e) {
      if (gen === columnRequestGen) {
        columnData.value = undefined
        if (e instanceof ApiError) {
          columnError.value = e.message
          columnErrorStatus.value = e.status
        } else if (e instanceof Error) {
          columnError.value = e.message
        } else {
          columnError.value = 'Request failed'
        }
      }
    } finally {
      if (gen === columnRequestGen) {
        columnLoading.value = false
      }
    }
  }

  // ── Watchers ─────────────────────────────────────────────────────

  watch(selectedNode, () => {
    selectedFieldPath.value = null
    selectedDistributionId.value = null
    columnsExpanded.value = false
    entityDetail.value = undefined
    columnData.value = undefined
    fieldsError.value = null
    columnError.value = null
    columnErrorStatus.value = null
    columnRequestGen++
    columnLoading.value = false
  })

  watch(selectedDistributionId, () => {
    selectedFieldPath.value = null
    entityDetail.value = undefined
  })

  watch([fieldSourceId, columnsExpanded], () => {
    if (fieldSourceId.value && columnsExpanded.value) {
      void loadFields()
    }
  })

  watch([datasetId, selectedFieldPath, direction, degree], () => {
    void runColumnFetch()
  })

  // ── Actions ──────────────────────────────────────────────────────

  function toggleColumnsExpanded() {
    columnsExpanded.value = !columnsExpanded.value
  }

  function selectFieldPath(path: string | null) {
    selectedFieldPath.value = path
  }

  function selectDistribution(id: string | null) {
    selectedDistributionId.value = id
  }

  return {
    showFieldSection,
    isDataset,
    isDistribution,
    needsDistributionPick,
    childDistributions,
    selectedDistributionId,
    selectDistribution,
    columnsExpanded,
    toggleColumnsExpanded,
    selectedFieldPath,
    selectFieldPath,
    fieldPaths,
    entityDetail,
    fieldsLoading,
    fieldsError,
    fieldsErrorStatus,
    columnData,
    columnLoading,
    columnError,
    columnErrorStatus,
    datasetId,
  }
}

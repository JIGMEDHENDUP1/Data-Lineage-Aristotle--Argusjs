<script setup lang="ts">
import { computed, ref, toRef, watch } from 'vue'
import ApiErrorAlert from '@/components/feedback/ApiErrorAlert.vue'
import LoadingState from '@/components/feedback/LoadingState.vue'
import ColumnLineageFocusedView from '@/components/lineage/ColumnLineageFocusedView.vue'
import { useLineageColumnExplorer } from '@/composables/useLineageColumnExplorer'
import { useSemanticDetail } from '@/composables/useSemanticDetail'
import { extractAllColumnLineage, stripHtmlForDisplay } from '@/lib/parseColumnLineage'
import { fetchColumnLineageDetail } from '@/services/lineageApi'
import { ApiError } from '@/services/apiClient'
import type { ColumnLineageRef } from '@/types/entity'
import type { LineageDegreeParam } from '@/services/lineageApi'
import type { GraphRenderNode, GraphRenderPayload } from '@/types/graphRenderModel'
import type { LineageDirection } from '@/types/lineage'
import type {
  ColumnLineageDetailResponse,
  ColumnLineageEdge,
} from '@/types/columnLineageDetail'

const props = defineProps<{
  selectedNode: GraphRenderNode | null
  direction: LineageDirection
  degree: LineageDegreeParam
  graphPayload: GraphRenderPayload | null
}>()

const selectedRef = toRef(props, 'selectedNode')
const directionRef = toRef(props, 'direction')
const degreeRef = toRef(props, 'degree')
const payloadRef = toRef(props, 'graphPayload')

const {
  showFieldSection,
  needsDistributionPick,
  childDistributions,
  selectedDistributionId,
  selectDistribution,
  columnsExpanded,
  toggleColumnsExpanded,
  selectedFieldPath,
  selectFieldPath,
  entityDetail,
  fieldsLoading,
  fieldsError,
  fieldsErrorStatus,
  columnData,
  columnLoading,
  columnError,
  columnErrorStatus,
  datasetId,
} = useLineageColumnExplorer(selectedRef, directionRef, degreeRef, payloadRef)

// ── Entity kind helpers ──────────────────────────────────────
const isDataset = computed(() => props.selectedNode?.entityKind === 'DATASET')
const isDistribution = computed(() => props.selectedNode?.entityKind === 'DISTRIBUTION')

// Extract parsed column lineage from all sources (resolved relationships + HTML fallbacks)
const columnLineageMap = computed(() => {
  const fields = entityDetail.value?.fields ?? []
  return extractAllColumnLineage(fields)
})

const hasAnyColumnLineage = computed(() => columnLineageMap.value.size > 0)

// Full field details for display — includes lineageDetails, specificInformation, and ddepId
// so we can surface richer per-column metadata in the detail area.
const fieldDetails = computed(() => {
  const fields = entityDetail.value?.fields ?? []
  return fields.map(f => ({
    path: f.path,
    type: f.type,
    dataElementId: f.dataElementId ?? null,
    dataElementName: (f as unknown as Record<string, unknown>).dataElementName as string | null ?? null,
    order: f.order ?? null,
    ddepId: f.ddepId ?? null,
    // lineageDetails / specificInformation: raw HTML from the Aristotle API (per PDF)
    lineageDetailsHtml: f.lineageDetails ?? null,
    specificInformationHtml: f.specificInformation ?? null,
    // All lineage refs (structured + HTML fallback, prioritized)
    lineageRefs: columnLineageMap.value.get(f.path) ?? [] as ColumnLineageRef[],
    hasLineage: (columnLineageMap.value.get(f.path) ?? []).length > 0,
    // Resolved structured lineage from backend (for display priority)
    resolvedLineageRelationships: f.resolvedLineageRelationships ?? [],
    // Whether this field has structured lineage from lineage_relationships
    hasStructuredLineage: (f.resolvedLineageRelationships ?? []).length > 0,
    // Raw lineage_relationships UUIDs count
    rawLineageRelCount: (f.lineageRelationships ?? []).length,
  }))
})

// Show column lineage when a field is selected and we have a dataset ID
const showColumnLineage = computed(() =>
  selectedFieldPath.value && datasetId.value
)

// ── DISTRIBUTION LINEAGE ──────────────────────────────────
// Show distribution-to-distribution lineage edges for distributions
// that are children of the selected dataset (or the selected distribution itself)

const distributionLineageEdges = computed(() => {
  const n = props.selectedNode
  const p = props.graphPayload
  if (!n || !p) return []

  const distIds = new Set<string>()

  if (n.entityKind === 'DISTRIBUTION') {
    distIds.add(n.id)
  } else if (n.entityKind === 'DATASET') {
    for (const e of p.edges) {
      if (e.fromId === n.id && e.edgeKind === 'DATASET_TO_DISTRIBUTION') {
        distIds.add(e.toId)
      }
    }
  }

  if (distIds.size === 0) return []

  const lineageEdges: Array<{
    id: string
    from: { id: string; label: string }
    to: { id: string; label: string }
    edgeKind: string
  }> = []

  const DIST_LINEAGE_PREFIXES = ['DIST_PROVENANCE', 'COLUMN_FLOW']

  for (const e of p.edges) {
    const isDistLineage = DIST_LINEAGE_PREFIXES.some(
      prefix => e.edgeKind === prefix || e.edgeKind.startsWith(prefix + ':')
    )
    if (!isDistLineage) continue

    if (distIds.has(e.fromId) || distIds.has(e.toId)) {
      const fromNode = p.nodes.find(nd => nd.id === e.fromId)
      const toNode = p.nodes.find(nd => nd.id === e.toId)
      lineageEdges.push({
        id: e.id,
        from: { id: e.fromId, label: fromNode?.label ?? e.fromId },
        to: { id: e.toId, label: toNode?.label ?? e.toId },
        edgeKind: e.edgeKind,
      })
    }
  }

  return lineageEdges
})

const hasDistributionLineage = computed(() => distributionLineageEdges.value.length > 0)

// Parent dataset info for distributions (shows lineage context)
const parentDatasetInfo = computed(() => {
  const n = props.selectedNode
  const p = props.graphPayload
  if (!n || !p || n.entityKind !== 'DISTRIBUTION') return null

  for (const e of p.edges) {
    if (e.toId === n.id && e.edgeKind === 'DATASET_TO_DISTRIBUTION') {
      const parentNode = p.nodes.find(nd => nd.id === e.fromId)
      if (parentNode) {
        const upstream: string[] = []
        const downstream: string[] = []
        for (const edge of p.edges) {
          if (edge.edgeKind === 'DATASET_TO_DISTRIBUTION') continue
          if (edge.toId === parentNode.id) {
            const src = p.nodes.find(nd => nd.id === edge.fromId)
            if (src) upstream.push(src.label)
          }
          if (edge.fromId === parentNode.id) {
            const tgt = p.nodes.find(nd => nd.id === edge.toId)
            if (tgt && tgt.entityKind === 'DATASET') downstream.push(tgt.label)
          }
        }
        return { name: parentNode.label, id: parentNode.id, upstream, downstream }
      }
    }
  }
  return null
})

/**
 * The distribution ID whose columns we should fetch classification-detail
 * for. A dataset drills into a picked child distribution; a distribution
 * drills into itself.
 */
const currentDistributionId = computed((): string | null => {
  if (props.selectedNode?.entityKind === 'DISTRIBUTION') return props.selectedNode.id
  if (isDataset.value && needsDistributionPick.value && selectedDistributionId.value) {
    return selectedDistributionId.value
  }
  if (isDataset.value && !needsDistributionPick.value) return props.selectedNode?.id ?? null
  return null
})

function onPickField(path: string) {
  selectFieldPath(selectedFieldPath.value === path ? null : path)
}

// ── Semantic detail for selected column's DataElement ──────────────
const selectedDataElementId = computed((): string | null => {
  const fp = selectedFieldPath.value
  if (!fp) return null
  const field = fieldDetails.value.find(f => f.path === fp)
  return field?.dataElementId ?? null
})

const semanticDeIdRef = computed(() => selectedDataElementId.value)
const { chain: semanticChain, loading: semanticLoading, error: semanticError } = useSemanticDetail(semanticDeIdRef)

function onPickDistribution(id: string) {
  selectDistribution(selectedDistributionId.value === id ? null : id)
}

// ── Helpers: should we show the columns section ──────────
const shouldShowColumnsSection = computed(() => {
  if (isDistribution.value) return true
  if (isDataset.value && needsDistributionPick.value && selectedDistributionId.value) return true
  if (isDataset.value && !needsDistributionPick.value) return true
  return false
})

// ═══════════════════════════════════════════════════════════════════════
//  COLUMN LINEAGE DETAIL FETCH
//  Powers the explicit-vs-inferred classification, confidence display,
//  and the inferred-sources table in the per-column detail card.
// ═══════════════════════════════════════════════════════════════════════
//
// Data comes from GET /lineage/column-detail?distributionId=<id>, which
// returns a unified list of column edges (type: 'explicit' | 'inferred')
// with reason codes and confidence scores produced by the Aristotle
// column-inference engine. We cache per-distribution for the lifetime of
// the currently-selected node to avoid duplicate fetches.

const columnDetailByDist = ref(new Map<string, ColumnLineageDetailResponse>())
const columnDetailLoadingIds = ref(new Set<string>())
const columnDetailErrorByDist = ref(new Map<string, string>())

async function loadColumnDetail(distId: string) {
  if (!distId) return
  if (columnDetailByDist.value.has(distId)) return
  if (columnDetailLoadingIds.value.has(distId)) return

  const nextLoading = new Set(columnDetailLoadingIds.value)
  nextLoading.add(distId)
  columnDetailLoadingIds.value = nextLoading

  try {
    const data = await fetchColumnLineageDetail({
      distributionId: distId,
      includeInferred: true,
    })
    const next = new Map(columnDetailByDist.value)
    next.set(distId, data)
    columnDetailByDist.value = next
    if (columnDetailErrorByDist.value.has(distId)) {
      const ne = new Map(columnDetailErrorByDist.value)
      ne.delete(distId)
      columnDetailErrorByDist.value = ne
    }
  } catch (e) {
    const msg =
      e instanceof ApiError ? e.message
      : e instanceof Error ? e.message
      : 'Failed to load column-lineage detail'
    const ne = new Map(columnDetailErrorByDist.value)
    ne.set(distId, msg)
    columnDetailErrorByDist.value = ne
  } finally {
    const next = new Set(columnDetailLoadingIds.value)
    next.delete(distId)
    columnDetailLoadingIds.value = next
  }
}

// Fetch column detail whenever the section is actually expanded and we
// know which distribution to inspect. If the user collapses or navigates
// away before the fetch completes we simply ignore the late result.
watch([currentDistributionId, columnsExpanded], ([distId, expanded]) => {
  if (expanded && distId) void loadColumnDetail(distId)
})

// When the selected node changes (e.g. user navigates to a new entity),
// drop any stale caches so re-opening the same distribution triggers a
// fresh load with current data. (Avoids showing outdated inference info.)
watch(selectedRef, () => {
  columnDetailByDist.value = new Map()
  columnDetailLoadingIds.value = new Set()
  columnDetailErrorByDist.value = new Map()
})

const columnDetailLoading = computed(() => {
  const d = currentDistributionId.value
  return d ? columnDetailLoadingIds.value.has(d) : false
})

const columnDetailError = computed(() => {
  const d = currentDistributionId.value
  return d ? columnDetailErrorByDist.value.get(d) ?? null : null
})

const columnDetailData = computed((): ColumnLineageDetailResponse | null => {
  const d = currentDistributionId.value
  return d ? columnDetailByDist.value.get(d) ?? null : null
})

/**
 * Map from target column key → edges that feed into that column.
 * We index under BOTH the DDEP UUID (`targetPathId`) and the logical path
 * (`targetLogicalPath`) so a field can be resolved by whichever identifier
 * is available on its `FieldDef`.
 */
const edgesByTargetKey = computed<Map<string, ColumnLineageEdge[]>>(() => {
  const map = new Map<string, ColumnLineageEdge[]>()
  const data = columnDetailData.value
  if (!data) return map

  const push = (key: string | null | undefined, e: ColumnLineageEdge) => {
    if (!key) return
    const arr = map.get(key)
    if (arr) arr.push(e)
    else map.set(key, [e])
  }
  for (const e of data.edges) {
    push(e.targetPathId, e)
    // Also index by logical path so fallback lookups still work; we
    // de-duplicate at lookup time using a source-signature.
    if (e.targetPathId !== e.targetLogicalPath) push(e.targetLogicalPath, e)
  }
  return map
})

/**
 * Resolve the full set of column-lineage edges for a given field,
 * combining both identifier indexes and dropping duplicates.
 */
function edgesForField(field: { path: string; ddepId: string | null }): ColumnLineageEdge[] {
  const result: ColumnLineageEdge[] = []
  const seen = new Set<string>()

  const candidates: string[] = []
  if (field.ddepId) candidates.push(field.ddepId)
  if (field.path) candidates.push(field.path)

  for (const key of candidates) {
    const edges = edgesByTargetKey.value.get(key)
    if (!edges) continue
    for (const e of edges) {
      // Dedup signature: a single edge may be indexed under two keys.
      const sig = `${e.type}::${e.sourceDistributionId ?? '-'}::${e.sourcePathId ?? '-'}::${e.sourceLogicalPath ?? '-'}::${e.reason}`
      if (seen.has(sig)) continue
      seen.add(sig)
      result.push(e)
    }
  }
  return result
}

// Per-field inferred/explicit counts (for the picker-table badge).
const edgeCountsByFieldPath = computed<Map<string, { explicit: number; inferred: number }>>(() => {
  const result = new Map<string, { explicit: number; inferred: number }>()
  for (const f of fieldDetails.value) {
    const edges = edgesForField({ path: f.path, ddepId: f.ddepId })
    let explicit = 0, inferred = 0
    for (const e of edges) {
      if (e.type === 'explicit') explicit++
      else inferred++
    }
    // Explicit via resolved_lineage_relationships must take precedence
    // (the column-detail endpoint uses the same data, but if for some
    // reason it hasn't loaded yet we still show the structured count).
    if (explicit === 0) explicit = f.resolvedLineageRelationships.length
    result.set(f.path, { explicit, inferred })
  }
  return result
})

// ═══════════════════════════════════════════════════════════════════════
//  SELECTED-FIELD DERIVED VIEWS
// ═══════════════════════════════════════════════════════════════════════

const selectedField = computed(() => {
  const fp = selectedFieldPath.value
  if (!fp) return null
  return fieldDetails.value.find(f => f.path === fp) ?? null
})

const selectedFieldEdges = computed<ColumnLineageEdge[]>(() => {
  const f = selectedField.value
  if (!f) return []
  return edgesForField({ path: f.path, ddepId: f.ddepId })
})

const selectedFieldExplicitEdges = computed(() =>
  selectedFieldEdges.value.filter(e => e.type === 'explicit'),
)
const selectedFieldInferredEdges = computed(() =>
  selectedFieldEdges.value.filter(e => e.type === 'inferred'),
)

/**
 * Overall classification for the per-column panel header.
 * Explicit wins over inferred wins over none.
 */
const selectedFieldClassification = computed<'explicit' | 'inferred' | 'none'>(() => {
  const f = selectedField.value
  if (!f) return 'none'
  if (f.hasStructuredLineage || selectedFieldExplicitEdges.value.length > 0) return 'explicit'
  if (selectedFieldInferredEdges.value.length > 0) return 'inferred'
  return 'none'
})

/**
 * Aggregate confidence for the selected column. Explicit edges are
 * always 1.0 (perfect confidence — they came directly from Aristotle's
 * `lineage_relationships`). Inferred edges are averaged. If both kinds
 * coexist we take the MAX confidence across the set since the explicit
 * edges are authoritative.
 */
const selectedFieldConfidencePct = computed<number | null>(() => {
  const edges = selectedFieldEdges.value
  if (edges.length === 0) {
    // Fall back to hasStructuredLineage — implies 100% if set
    if (selectedField.value?.hasStructuredLineage) return 100
    return null
  }
  const max = edges.reduce((m, e) => Math.max(m, e.confidence), 0)
  return Math.round(max * 100)
})

function confidenceLabel(pct: number | null): string {
  if (pct === null) return '—'
  if (pct >= 95) return 'Very High'
  if (pct >= 80) return 'High'
  if (pct >= 60) return 'Medium'
  if (pct >= 40) return 'Low'
  return 'Very Low'
}

function confidenceTier(pct: number | null): 'high' | 'mid' | 'low' | 'none' {
  if (pct === null) return 'none'
  if (pct >= 80) return 'high'
  if (pct >= 50) return 'mid'
  return 'low'
}

/**
 * Human-readable label for a backend inference reason code.
 * Keeps the user out of jargon territory.
 */
function reasonLabel(reason: string): string {
  switch (reason) {
    case 'lineage_relationships': return 'Direct Aristotle link'
    case 'data_element_exact_match': return 'Same data element'
    case 'normalized_name_match': return 'Matching normalised name'
    case 'fuzzy_name_match': return 'Similar column name'
    case 'positional': return 'Positional guess'
    default: return reason
  }
}

/**
 * Short one-line description of what an inference reason actually tests.
 */
function reasonDescription(reason: string): string {
  switch (reason) {
    case 'lineage_relationships':
      return 'Persisted in Aristotle as a direct column lineage relationship.'
    case 'data_element_exact_match':
      return 'Source and target share the same DataElement reference — the strongest automated signal.'
    case 'normalized_name_match':
      return 'Column names match after normalising case, punctuation and separators.'
    case 'fuzzy_name_match':
      return 'Column names are highly similar under a bigram-based fuzzy comparison.'
    case 'positional':
      return 'Inferred from column ordinal position — weakest signal, used only as a fallback.'
    default:
      return ''
  }
}
</script>

<template>
  <template v-if="showFieldSection">
    <!-- ═══════════════════════════════════════════════════════════
         SECTION 1: DISTRIBUTIONS (dataset view)
         Shows child distributions when a dataset is selected
         ═══════════════════════════════════════════════════════════ -->
    <section
      v-if="isDataset && needsDistributionPick"
      class="section"
      aria-label="Distributions"
    >
      <h3 class="section__title">Distributions</h3>

      <p class="section__hint">
        This dataset has {{ childDistributions.length }}
        distribution{{ childDistributions.length === 1 ? '' : 's' }}.
        Select one to view its columns.
      </p>
      <div class="dist-list" role="list">
        <button
          v-for="dist in childDistributions"
          :key="dist.id"
          type="button"
          class="dist-chip"
          :class="{ 'dist-chip--active': dist.id === selectedDistributionId }"
          role="listitem"
          @click="onPickDistribution(dist.id)"
        >
          {{ dist.label }}
        </button>
      </div>

      <!-- Distribution lineage for dataset's child distributions -->
      <div v-if="hasDistributionLineage" class="dist-lineage-ctx">
        <h5 class="dist-lineage-ctx__title">Distribution Lineage</h5>
        <div
          v-for="edge in distributionLineageEdges"
          :key="edge.id"
          class="dist-lineage-ctx__edge"
        >
          <span class="dist-lineage-ctx__from">{{ edge.from.label }}</span>
          <span class="dist-lineage-ctx__arrow">→</span>
          <span class="dist-lineage-ctx__to">{{ edge.to.label }}</span>
          <span class="dist-lineage-ctx__kind">{{ edge.edgeKind.replace('DIST_PROVENANCE:', '').replace('DIST_PROVENANCE', 'provenance').replace('COLUMN_FLOW', 'column flow') }}</span>
        </div>
      </div>
    </section>

    <!-- ═══════════════════════════════════════════════════════════
         SECTION 2: DISTRIBUTION LINEAGE (distribution view)
         Shows distribution-level lineage when a distribution is selected
         ═══════════════════════════════════════════════════════════ -->
    <section
      v-if="isDistribution && (hasDistributionLineage || parentDatasetInfo)"
      class="section section--dist-lineage"
      aria-label="Distribution lineage"
    >
      <h3 class="section__title section__title--dist">Distribution Lineage</h3>

      <!-- Parent dataset context -->
      <div v-if="parentDatasetInfo" class="parent-ctx">
        <p class="parent-ctx__label">
          Part of dataset <strong>{{ parentDatasetInfo.name }}</strong>
          <span class="parent-ctx__id">({{ parentDatasetInfo.id }})</span>
        </p>
        <p v-if="parentDatasetInfo.upstream.length > 0" class="parent-ctx__line">
          <span class="parent-ctx__dir parent-ctx__dir--up">&#8593; Upstream:</span>
          {{ parentDatasetInfo.upstream.join(', ') }}
        </p>
        <p v-if="parentDatasetInfo.downstream.length > 0" class="parent-ctx__line">
          <span class="parent-ctx__dir parent-ctx__dir--down">&#8595; Downstream:</span>
          {{ parentDatasetInfo.downstream.join(', ') }}
        </p>
        <p v-if="parentDatasetInfo.upstream.length === 0 && parentDatasetInfo.downstream.length === 0" class="parent-ctx__line parent-ctx__line--none">
          No dataset-level lineage neighbors in this graph.
        </p>
      </div>

      <!-- Distribution-to-distribution edges -->
      <div v-if="hasDistributionLineage" class="dist-lineage-ctx">
        <h5 class="dist-lineage-ctx__title">Distribution-level edges</h5>
        <div
          v-for="edge in distributionLineageEdges"
          :key="edge.id"
          class="dist-lineage-ctx__edge"
        >
          <span class="dist-lineage-ctx__from">{{ edge.from.label }}</span>
          <span class="dist-lineage-ctx__arrow">→</span>
          <span class="dist-lineage-ctx__to">{{ edge.to.label }}</span>
          <span class="dist-lineage-ctx__kind">{{ edge.edgeKind.replace('DIST_PROVENANCE:', '').replace('DIST_PROVENANCE', 'provenance').replace('COLUMN_FLOW', 'column flow') }}</span>
        </div>
      </div>

      <p v-if="!hasDistributionLineage && parentDatasetInfo" class="dist-lineage-none">
        No distribution-level lineage edges found in this graph.
      </p>
    </section>

    <!-- ═══════════════════════════════════════════════════════════
         SECTION 3: COLUMN DETAILS
         Metadata, evidence, and semantic context for each column.
         The VISUAL lineage now lives on the main graph (expand a
         distribution there to see column-to-column connections);
         this panel carries the information the graph can't show:
         explicit vs inferred classification, confidence, reason
         codes, specific information, lineage notes, and the full
         ISO/IEC 11179 semantic chain.
         ═══════════════════════════════════════════════════════════ -->
    <section
      v-if="shouldShowColumnsSection"
      class="section"
      aria-label="Column details"
    >
      <h3 class="section__title">Column Details</h3>
      <p class="section__hint">
        Deeper metadata for each column — explicit vs inferred lineage,
        confidence, evidence, and semantic context. The visual lineage
        itself is shown on the main graph (expand a distribution there
        to see column-to-column connections).
      </p>

      <div class="view-toggle">
        <button
          type="button"
          class="disclosure"
          :aria-expanded="columnsExpanded"
          @click="toggleColumnsExpanded"
        >
          {{ columnsExpanded ? 'Hide details' : 'Show details' }}
        </button>
      </div>

      <template v-if="columnsExpanded">
        <LoadingState v-if="fieldsLoading" class="block" label="Loading columns…" />
        <ApiErrorAlert
          v-else-if="fieldsError"
          class="block"
          :message="fieldsError"
          :status="fieldsErrorStatus"
        />
        <p v-else-if="fieldDetails.length === 0" class="empty" role="status">
          No column definitions found in this distribution.
        </p>

        <div v-else class="columns-section">
          <!-- Column picker table: shows every column with an at-a-glance
               "Lineage" badge. Clicking a row reveals the rich detail card. -->
          <div class="col-table-wrap">
            <table class="col-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Column</th>
                  <th>Type</th>
                  <th>Data Element</th>
                  <th>Lineage</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="field in fieldDetails"
                  :key="field.path"
                  class="col-row"
                  :class="{
                    'col-row--active': field.path === selectedFieldPath,
                    'col-row--has-lineage': field.hasLineage,
                    'col-row--has-structured': field.hasStructuredLineage,
                  }"
                  @click="onPickField(field.path)"
                >
                  <td class="col-cell col-cell--order">{{ field.order ?? '–' }}</td>
                  <td class="col-cell col-cell--path">
                    <code>{{ field.path }}</code>
                  </td>
                  <td class="col-cell col-cell--type">{{ field.type !== 'unknown' && field.type !== '-' ? field.type : '–' }}</td>
                  <td class="col-cell col-cell--de">
                    <span v-if="field.dataElementName" class="de-name">{{ field.dataElementName }}</span>
                    <span v-if="field.dataElementId" class="de-id" :class="{ 'de-id--only': !field.dataElementName }">({{ field.dataElementId }})</span>
                    <span v-if="!field.dataElementId && !field.dataElementName" class="col-none">–</span>
                  </td>
                  <td class="col-cell col-cell--lineage">
                    <!--
                      Badge logic, in precedence order:
                        1. Explicit OR inferred counts from column-detail endpoint
                        2. Structured lineage from resolved_lineage_relationships
                        3. Parsed HTML lineage (legacy)
                        4. Unresolved UUIDs
                        5. None
                    -->
                    <template v-if="edgeCountsByFieldPath.get(field.path) && (edgeCountsByFieldPath.get(field.path)!.explicit > 0 || edgeCountsByFieldPath.get(field.path)!.inferred > 0)">
                      <span
                        v-if="edgeCountsByFieldPath.get(field.path)!.explicit > 0"
                        class="lineage-badge lineage-badge--structured"
                        :title="`${edgeCountsByFieldPath.get(field.path)!.explicit} explicit source(s)`"
                      >
                        {{ edgeCountsByFieldPath.get(field.path)!.explicit }} explicit
                      </span>
                      <span
                        v-if="edgeCountsByFieldPath.get(field.path)!.inferred > 0"
                        class="lineage-badge lineage-badge--inferred"
                        :title="`${edgeCountsByFieldPath.get(field.path)!.inferred} inferred source(s)`"
                      >
                        {{ edgeCountsByFieldPath.get(field.path)!.inferred }} inferred
                      </span>
                    </template>
                    <span v-else-if="field.hasStructuredLineage" class="lineage-badge lineage-badge--structured" :title="`${field.resolvedLineageRelationships.length} structured source(s)`">
                      {{ field.resolvedLineageRelationships.length }} explicit
                    </span>
                    <span v-else-if="field.hasLineage" class="lineage-badge" :title="`${field.lineageRefs.length} source(s) (from HTML)`">
                      {{ field.lineageRefs.length }} source{{ field.lineageRefs.length === 1 ? '' : 's' }}
                    </span>
                    <span v-else-if="field.rawLineageRelCount > 0" class="lineage-badge lineage-badge--unresolved" :title="`${field.rawLineageRelCount} unresolved UUID(s)`">
                      {{ field.rawLineageRelCount }} link{{ field.rawLineageRelCount === 1 ? '' : 's' }}
                    </span>
                    <span v-else class="col-none">–</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <p class="col-hint">
            {{ fieldDetails.length }} column{{ fieldDetails.length === 1 ? '' : 's' }}
            <template v-if="hasAnyColumnLineage">
              · {{ columnLineageMap.size }} with lineage
            </template>
            · click a row for full details
          </p>

          <!-- ══════════════════════════════════════════════════════
               RICH PER-COLUMN DETAIL
               Appears when a column row is selected. Layered as a set
               of cards so users can skim for what they care about.
               ══════════════════════════════════════════════════════ -->
          <div v-if="selectedFieldPath && selectedField" class="col-detail">
            <!-- Header: column path + classification pill -->
            <div class="col-detail__header">
              <code class="col-detail__path">{{ selectedFieldPath }}</code>
              <span
                class="class-pill"
                :class="`class-pill--${selectedFieldClassification}`"
                :title="selectedFieldClassification === 'explicit'
                  ? 'At least one explicit upstream source from Aristotle'
                  : selectedFieldClassification === 'inferred'
                    ? 'No explicit sources — relationships detected automatically'
                    : 'No upstream lineage detected'"
              >
                {{
                  selectedFieldClassification === 'explicit' ? 'Explicit'
                  : selectedFieldClassification === 'inferred' ? 'Inferred'
                  : 'No lineage'
                }}
              </span>
            </div>

            <!-- ── CARD: Identity ─────────────────────────── -->
            <div class="info-card">
              <h5 class="info-card__title">Identity</h5>
              <dl class="info-dl">
                <dt>Logical path</dt>
                <dd><code>{{ selectedField.path }}</code></dd>

                <dt>Physical type</dt>
                <dd>
                  <span v-if="selectedField.type && selectedField.type !== 'unknown' && selectedField.type !== '-'">
                    {{ selectedField.type }}
                  </span>
                  <span v-else class="info-dl__none">not specified</span>
                </dd>

                <dt>Order</dt>
                <dd>
                  <span v-if="selectedField.order !== null">{{ selectedField.order }}</span>
                  <span v-else class="info-dl__none">—</span>
                </dd>

                <dt>DDEP UUID</dt>
                <dd>
                  <code v-if="selectedField.ddepId" class="uuid">{{ selectedField.ddepId }}</code>
                  <span v-else class="info-dl__none">—</span>
                </dd>

                <dt>Data element</dt>
                <dd>
                  <template v-if="selectedField.dataElementId || selectedField.dataElementName">
                    <span v-if="selectedField.dataElementName" class="de-name-inline">{{ selectedField.dataElementName }}</span>
                    <code v-if="selectedField.dataElementId" class="uuid">{{ selectedField.dataElementId }}</code>
                  </template>
                  <span v-else class="info-dl__none">not linked</span>
                </dd>
              </dl>
            </div>

            <!-- ── CARD: Lineage classification ───────────── -->
            <div class="info-card info-card--class">
              <h5 class="info-card__title">Lineage Classification</h5>

              <!-- Still loading? -->
              <div v-if="columnDetailLoading" class="info-card__note info-card__note--loading">
                Resolving inference signals…
              </div>
              <div v-else-if="columnDetailError" class="info-card__note info-card__note--error">
                Could not load inference signals: {{ columnDetailError }}
              </div>
              <template v-else>
                <dl class="class-dl">
                  <dt>Status</dt>
                  <dd>
                    <span
                      class="class-pill"
                      :class="`class-pill--${selectedFieldClassification}`"
                    >
                      {{
                        selectedFieldClassification === 'explicit' ? 'Explicit'
                        : selectedFieldClassification === 'inferred' ? 'Inferred'
                        : 'No lineage'
                      }}
                    </span>
                  </dd>

                  <dt>Explicit sources</dt>
                  <dd>
                    <span class="src-count src-count--explicit">
                      {{ Math.max(
                        selectedFieldExplicitEdges.length,
                        selectedField.resolvedLineageRelationships.length,
                      ) }}
                    </span>
                    <span class="info-dl__note">persisted in Aristotle</span>
                  </dd>

                  <dt>Inferred sources</dt>
                  <dd>
                    <span class="src-count src-count--inferred">
                      {{ selectedFieldInferredEdges.length }}
                    </span>
                    <span class="info-dl__note">auto-detected, not persisted</span>
                  </dd>

                  <dt>Confidence</dt>
                  <dd>
                    <span
                      v-if="selectedFieldConfidencePct !== null"
                      class="conf-chip"
                      :class="`conf-chip--${confidenceTier(selectedFieldConfidencePct)}`"
                    >
                      <span class="conf-chip__pct">{{ selectedFieldConfidencePct }}%</span>
                      <span class="conf-chip__label">{{ confidenceLabel(selectedFieldConfidencePct) }}</span>
                    </span>
                    <span v-else class="info-dl__none">—</span>
                  </dd>
                </dl>

                <!-- Rolled-up reason codes so users instantly see WHY
                     the app classifies this column the way it does. -->
                <div v-if="selectedFieldEdges.length > 0" class="reason-list">
                  <div class="reason-list__title">Evidence signals</div>
                  <div
                    v-for="(rec, i) in (() => {
                      // Unique reasons in insertion order
                      const seen = new Set<string>()
                      const out: Array<{ reason: string; type: 'explicit' | 'inferred'; maxConf: number }> = []
                      for (const e of selectedFieldEdges) {
                        if (seen.has(e.reason)) {
                          const existing = out.find(o => o.reason === e.reason)
                          if (existing) existing.maxConf = Math.max(existing.maxConf, e.confidence)
                          continue
                        }
                        seen.add(e.reason)
                        out.push({ reason: e.reason, type: e.type, maxConf: e.confidence })
                      }
                      return out
                    })()"
                    :key="i"
                    class="reason-row"
                    :class="`reason-row--${rec.type}`"
                  >
                    <span class="reason-row__label">{{ reasonLabel(rec.reason) }}</span>
                    <span class="reason-row__conf">{{ Math.round(rec.maxConf * 100) }}%</span>
                    <p class="reason-row__desc">{{ reasonDescription(rec.reason) }}</p>
                  </div>
                </div>
              </template>
            </div>

            <!-- ── CARD: Explicit upstream sources ────────── -->
            <div
              v-if="selectedField.resolvedLineageRelationships.length > 0"
              class="info-card info-card--explicit"
            >
              <h5 class="info-card__title">Explicit upstream sources</h5>
              <p class="info-card__note">
                Stored in Aristotle as <code>lineage_relationships</code>.
                These are authoritative — resolved from DDEP UUIDs by the backend.
              </p>
              <div class="lineage-table-wrap lineage-table-wrap--structured">
                <table class="lineage-table">
                  <thead>
                    <tr>
                      <th>Source distribution</th>
                      <th>Source column</th>
                      <th>Source path ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="(rel, i) in selectedField.resolvedLineageRelationships"
                      :key="i"
                    >
                      <td>
                        {{ rel.sourceDistributionName ?? '(unknown)' }}
                        <span v-if="rel.sourceDistributionId" class="src-id">({{ rel.sourceDistributionId }})</span>
                      </td>
                      <td><code>{{ rel.sourceLogicalPath ?? '(unresolved)' }}</code></td>
                      <td class="src-uuid">{{ rel.sourcePathId }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Legacy HTML-parsed lineage (only shown when there is no
                 structured data at all — keeps backwards compatibility) -->
            <div
              v-else-if="selectedField.lineageRefs.length > 0"
              class="info-card"
            >
              <h5 class="info-card__title">Column lineage <span class="info-card__title-note">(from HTML)</span></h5>
              <div class="lineage-table-wrap">
                <table class="lineage-table">
                  <thead>
                    <tr>
                      <th>Source distribution</th>
                      <th>Source column</th>
                      <th>Transformation</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="(ref, i) in selectedField.lineageRefs"
                      :key="i"
                    >
                      <td>
                        {{ ref.sourceDistributionName }}
                        <span v-if="ref.sourceDistributionId" class="src-id">({{ ref.sourceDistributionId }})</span>
                      </td>
                      <td><code>{{ ref.sourceFieldName }}</code></td>
                      <td>
                        <code v-if="ref.transformation">{{ ref.transformation }}</code>
                        <span v-else class="col-none">–</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- ── CARD: Inferred upstream sources ────────── -->
            <div
              v-if="selectedFieldInferredEdges.length > 0"
              class="info-card info-card--inferred"
            >
              <h5 class="info-card__title">Inferred upstream sources</h5>
              <p class="info-card__note">
                Detected at runtime by the column-inference engine.
                These are <strong>not</strong> persisted back to Aristotle —
                they only suggest likely column relationships based on metadata signals.
              </p>
              <div class="lineage-table-wrap lineage-table-wrap--inferred">
                <table class="lineage-table">
                  <thead>
                    <tr>
                      <th>Source distribution</th>
                      <th>Source column</th>
                      <th>Reason</th>
                      <th>Confidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="(edge, i) in selectedFieldInferredEdges"
                      :key="i"
                    >
                      <td>
                        {{ edge.sourceDistributionName ?? '(unknown)' }}
                        <span v-if="edge.sourceDistributionId" class="src-id">({{ edge.sourceDistributionId }})</span>
                      </td>
                      <td><code>{{ edge.sourceLogicalPath ?? '(unresolved)' }}</code></td>
                      <td>{{ reasonLabel(edge.reason) }}</td>
                      <td>
                        <span
                          class="conf-chip conf-chip--sm"
                          :class="`conf-chip--${confidenceTier(Math.round(edge.confidence * 100))}`"
                        >
                          {{ Math.round(edge.confidence * 100) }}%
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Helpful null state when we've loaded and found nothing -->
            <div
              v-if="!columnDetailLoading && !columnDetailError
                && selectedField.resolvedLineageRelationships.length === 0
                && selectedFieldInferredEdges.length === 0
                && selectedField.lineageRefs.length === 0"
              class="info-card info-card--muted"
            >
              <p class="col-detail__none">
                No column-level lineage metadata for this field.
                The column is either an origin (not derived from another column)
                or its source isn't registered in Aristotle.
              </p>
            </div>

            <!-- ── CARD: Specific information ─────────────── -->
            <div v-if="selectedField.specificInformationHtml" class="info-card">
              <h5 class="info-card__title">Specific information</h5>
              <p class="info-card__note">
                Free-form notes attached to the Distribution Data Element Path in Aristotle.
                Often contains generation formulas, business rules, or units of measure.
              </p>
              <div class="info-card__prose">
                {{ stripHtmlForDisplay(selectedField.specificInformationHtml) }}
              </div>
            </div>

            <!-- ── CARD: Lineage notes ────────────────────── -->
            <div v-if="selectedField.lineageDetailsHtml" class="info-card">
              <h5 class="info-card__title">Lineage notes</h5>
              <p class="info-card__note">
                Additional lineage derivation notes recorded on the column in Aristotle.
              </p>
              <div class="info-card__prose">
                {{ stripHtmlForDisplay(selectedField.lineageDetailsHtml) }}
              </div>
            </div>

            <!-- ── CARD: Semantic metadata (ISO/IEC 11179) ─ -->
            <div v-if="selectedDataElementId" class="info-card info-card--semantic">
              <h5 class="info-card__title">Semantic metadata <span class="info-card__title-note">(ISO/IEC 11179)</span></h5>
              <LoadingState v-if="semanticLoading" label="Loading semantic chain…" />
              <p v-else-if="semanticError" class="col-detail__none">{{ semanticError }}</p>
              <template v-else-if="semanticChain">
                <dl class="semantic-dl">
                  <template v-if="semanticChain.dataElement">
                    <dt>Data Element</dt>
                    <dd>
                      <strong>{{ semanticChain.dataElement.name }}</strong>
                      <span class="semantic-id">({{ semanticChain.dataElement.id }})</span>
                      <p v-if="semanticChain.dataElement.definition" class="semantic-def">{{ semanticChain.dataElement.definition }}</p>
                    </dd>
                  </template>
                  <template v-if="semanticChain.dataElementConcept">
                    <dt>Concept</dt>
                    <dd>
                      {{ semanticChain.dataElementConcept.name }}
                      <span class="semantic-id">({{ semanticChain.dataElementConcept.id }})</span>
                    </dd>
                  </template>
                  <template v-if="semanticChain.objectClass">
                    <dt>Object Class</dt>
                    <dd>{{ semanticChain.objectClass.name }}</dd>
                  </template>
                  <template v-if="semanticChain.property">
                    <dt>Property</dt>
                    <dd>{{ semanticChain.property.name }}</dd>
                  </template>
                  <template v-if="semanticChain.valueDomain">
                    <dt>Value Domain</dt>
                    <dd>
                      {{ semanticChain.valueDomain.name }}
                      <span v-if="semanticChain.valueDomain.format" class="semantic-format">
                        Format: {{ semanticChain.valueDomain.format }}
                      </span>
                    </dd>
                  </template>
                  <template v-if="semanticChain.dataType">
                    <dt>Data Type</dt>
                    <dd>{{ semanticChain.dataType.name }}</dd>
                  </template>
                  <template v-if="semanticChain.unitOfMeasure">
                    <dt>Unit</dt>
                    <dd>{{ semanticChain.unitOfMeasure.name }}</dd>
                  </template>
                </dl>
                <div v-if="semanticChain.permissibleValues && semanticChain.permissibleValues.length > 0" class="pv-section">
                  <h6 class="pv-title">Permissible values</h6>
                  <div class="pv-list">
                    <div v-for="(pv, i) in semanticChain.permissibleValues.slice(0, 20)" :key="i" class="pv-item">
                      <code class="pv-code">{{ pv.value }}</code>
                      <span v-if="pv.meaning" class="pv-meaning">{{ pv.meaning }}</span>
                    </div>
                    <p v-if="semanticChain.permissibleValues.length > 20" class="pv-more">
                      +{{ semanticChain.permissibleValues.length - 20 }} more values
                    </p>
                  </div>
                </div>
              </template>
            </div>
          </div>

          <!-- Neighbourhood column-lineage from GET /lineage/column
               (mock-only endpoint). Kept because it surfaces evidence,
               provenance and confidence from a different source than
               the inference engine. -->
          <ColumnLineageFocusedView
            v-if="showColumnLineage"
            :data="columnData ?? null"
            :loading="columnLoading"
            :error="columnError"
            :error-status="columnErrorStatus"
          />
        </div>
      </template>
    </section>
  </template>
</template>

<style scoped>
.section {
  padding: 0.85rem 1rem 1rem;
  background: var(--dl-surface, #fff);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: var(--dl-radius-md, 10px);
  margin-top: 0;
  box-shadow: var(--dl-shadow-card, 0 1px 2px rgba(15, 23, 42, 0.04));
  overflow: hidden;
  min-width: 0;
}

.section--dist-lineage {
  border-left: 3px solid #6366f1;
  background: #fafafe;
}

.section__head {
  margin-bottom: 0.35rem;
}

.section__title {
  margin: 0 0 0.35rem;
  font-size: 0.6875rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--dl-text-muted, #64748b);
}

.section__title--dist {
  color: #6366f1;
}

.section__hint {
  margin: 0 0 0.55rem;
  font-size: 0.78rem;
  color: var(--dl-text-muted, #64748b);
  line-height: 1.45;
}

/* ── Distribution lineage context ──────── */

.dist-lineage-ctx {
  margin-top: 0.5rem;
  padding: 0.55rem 0.7rem;
  background: #fef7ed;
  border: 1px solid #fed7aa;
  border-radius: 6px;
}

.dist-lineage-ctx__title {
  margin: 0 0 0.35rem;
  font-size: 0.6rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #c2410c;
}

.dist-lineage-ctx__edge {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.75rem;
  padding: 0.2rem 0;
  flex-wrap: wrap;
  min-width: 0;
}

.dist-lineage-ctx__from,
.dist-lineage-ctx__to {
  font-weight: 600;
  color: #1e293b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 7rem;
}

.dist-lineage-ctx__arrow {
  color: #94a3b8;
  font-weight: 600;
}

.dist-lineage-ctx__kind {
  font-size: 0.62rem;
  font-weight: 600;
  color: #92400e;
  padding: 0.1rem 0.3rem;
  border-radius: 3px;
  background: #ffedd5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 6rem;
}

.dist-lineage-none {
  margin: 0.35rem 0 0;
  font-size: 0.78rem;
  color: #94a3b8;
  font-style: italic;
}

/* ── Parent dataset context (for distributions) ──── */

.parent-ctx {
  margin-bottom: 0.65rem;
  padding: 0.55rem 0.7rem;
  background: #f8fafc;
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: 6px;
}

.parent-ctx__label {
  margin: 0 0 0.25rem;
  font-size: 0.78rem;
  color: #475569;
}

.parent-ctx__label strong {
  color: #0f172a;
}

.parent-ctx__id {
  color: #94a3b8;
  font-size: 0.72rem;
}

.parent-ctx__line {
  margin: 0.15rem 0 0;
  font-size: 0.75rem;
  color: #475569;
}

.parent-ctx__line--none {
  color: #94a3b8;
  font-style: italic;
}

.parent-ctx__dir {
  font-weight: 700;
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-right: 0.25rem;
}

.parent-ctx__dir--up {
  color: #059669;
}

.parent-ctx__dir--down {
  color: #2563eb;
}

/* ── View toggle ─────────────────────────────────── */

.view-toggle {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  margin-top: 0.35rem;
}

.disclosure {
  padding: 0.4rem 0.8rem;
  border-radius: var(--dl-radius-sm, 6px);
  border: 1px solid var(--dl-border-strong, #cbd5e1);
  background: var(--dl-surface, #fff);
  font-size: 0.8125rem;
  font-weight: 600;
  cursor: pointer;
  color: var(--dl-text, #334155);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}

.disclosure:hover {
  background: var(--dl-accent-soft, #eff6ff);
  border-color: rgba(37, 99, 235, 0.35);
  color: var(--dl-accent-strong, #1d4ed8);
}

/* ── Distribution picker ─────────────────────────────── */

.dist-list {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  margin-bottom: 0.5rem;
}

.dist-chip {
  padding: 0.3rem 0.55rem;
  border-radius: 6px;
  border: 1px solid #e0e7ff;
  background: #fff;
  font-size: 0.78rem;
  cursor: pointer;
  color: #4338ca;
  font-weight: 500;
  transition: background 0.1s, border-color 0.1s;
}

.dist-chip:hover {
  border-color: #a5b4fc;
  background: #eef2ff;
}

.dist-chip--active {
  border-color: #6366f1;
  background: #e0e7ff;
  color: #3730a3;
  font-weight: 600;
}

/* ── Column table ────────────────────────────────────── */

.block {
  margin-top: 0.75rem;
}

.empty {
  margin: 0.75rem 0 0;
  font-size: 0.88rem;
  color: #64748b;
}

.columns-section {
  margin-top: 0.65rem;
}

.col-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: 6px;
}

.col-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.78rem;
}

.col-table th {
  padding: 0.4rem 0.55rem;
  text-align: left;
  background: var(--dl-surface-inset, #f1f5f9);
  font-weight: 700;
  font-size: 0.625rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--dl-heading, #0f172a);
  border-bottom: 2px solid var(--dl-border-strong, #cbd5e1);
}

.col-row {
  cursor: pointer;
  transition: background 0.1s;
}

.col-row:hover {
  background: var(--dl-accent-soft, #eff6ff);
}

.col-row--active {
  background: #dbeafe;
}

.col-row--has-lineage .col-cell--path code {
  color: #1d4ed8;
}

.col-row--has-structured .col-cell--path code {
  color: #059669;
}

.col-cell {
  padding: 0.35rem 0.55rem;
  border-bottom: 1px solid var(--dl-border, #e2e8f0);
  vertical-align: middle;
}

.col-cell--order {
  color: #94a3b8;
  width: 2rem;
  text-align: center;
}

.col-cell--path code {
  font-family: ui-monospace, monospace;
  font-size: 0.78rem;
  font-weight: 600;
  color: #0f172a;
  background: transparent;
  border: none;
  padding: 0;
}

.col-cell--type {
  color: #64748b;
  font-size: 0.72rem;
}

.col-cell--de {
  font-size: 0.72rem;
  line-height: 1.35;
}

.de-name {
  display: block;
  color: #047857;
  font-weight: 500;
}

.de-id {
  display: block;
  font-family: ui-monospace, monospace;
  color: #94a3b8;
  font-size: 0.68rem;
}

.de-id--only {
  color: #047857;
  font-weight: 500;
  font-family: ui-monospace, monospace;
}

.col-none {
  color: #cbd5e1;
}

.col-cell--lineage {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}

.lineage-badge {
  display: inline-block;
  padding: 0.1rem 0.35rem;
  border-radius: 3px;
  background: #dbeafe;
  color: #1d4ed8;
  font-size: 0.65rem;
  font-weight: 700;
}

.lineage-badge--structured {
  background: #d1fae5;
  color: #047857;
}

.lineage-badge--inferred {
  background: #fef3c7;
  color: #92400e;
}

.lineage-badge--unresolved {
  background: #fef3c7;
  color: #92400e;
}

.col-hint {
  margin: 0.45rem 0 0;
  font-size: 0.72rem;
  color: #94a3b8;
}

/* ═══════════════════════════════════════════════════════════════════
   RICH PER-COLUMN DETAIL
   Multi-card layout that replaces the old "Table vs Graph" toggle.
   ═══════════════════════════════════════════════════════════════════ */

.col-detail {
  margin-top: 0.85rem;
  padding: 0.75rem;
  background: linear-gradient(180deg, #fbfbff 0%, #f4f6fb 100%);
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.col-detail__header {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  padding-bottom: 0.55rem;
  border-bottom: 1px dashed #cbd5e1;
  flex-wrap: wrap;
}

.col-detail__path {
  flex: 1 1 auto;
  font-family: ui-monospace, monospace;
  font-weight: 700;
  font-size: 0.85rem;
  color: #0f172a;
  background: transparent;
  border: none;
  padding: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.col-detail__none {
  margin: 0.15rem 0 0;
  font-size: 0.78rem;
  color: #94a3b8;
  font-style: italic;
}

/* ── Classification pill ─────────────────────────── */

.class-pill {
  display: inline-flex;
  align-items: center;
  padding: 0.18rem 0.55rem;
  border-radius: 999px;
  font-size: 0.62rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  line-height: 1;
  flex-shrink: 0;
}

.class-pill--explicit {
  background: #d1fae5;
  color: #047857;
  border: 1px solid #a7f3d0;
}

.class-pill--inferred {
  background: #fef3c7;
  color: #92400e;
  border: 1px solid #fde68a;
}

.class-pill--none {
  background: #f1f5f9;
  color: #64748b;
  border: 1px solid #e2e8f0;
}

/* ── Info card base ──────────────────────────────── */

.info-card {
  padding: 0.65rem 0.75rem;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.info-card--class {
  border-left: 3px solid #6366f1;
}

.info-card--explicit {
  border-left: 3px solid #10b981;
  background: #fafefc;
}

.info-card--inferred {
  border-left: 3px solid #f59e0b;
  background: #fffdf7;
}

.info-card--semantic {
  border-left: 3px solid #14b8a6;
  background: #f0fdfa;
}

.info-card--muted {
  background: #fafbfc;
  border-style: dashed;
}

.info-card__title {
  margin: 0 0 0.4rem;
  font-size: 0.68rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #334155;
  display: flex;
  align-items: baseline;
  gap: 0.3rem;
}

.info-card__title-note {
  font-weight: 500;
  font-size: 0.58rem;
  color: #94a3b8;
  text-transform: none;
  letter-spacing: normal;
}

.info-card__note {
  margin: 0 0 0.5rem;
  font-size: 0.72rem;
  line-height: 1.45;
  color: #64748b;
}

.info-card__note code {
  font-family: ui-monospace, monospace;
  font-size: 0.68rem;
  background: #f1f5f9;
  padding: 0.05rem 0.25rem;
  border-radius: 3px;
  color: #334155;
}

.info-card__note--loading {
  color: #6366f1;
  font-style: italic;
}

.info-card__note--error {
  color: #b91c1c;
}

.info-card__prose {
  padding: 0.45rem 0.6rem;
  background: #faf5ff;
  border: 1px solid #e9d5ff;
  border-radius: 6px;
  font-size: 0.75rem;
  color: #3b0764;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}

.info-card--inferred .info-card__prose,
.info-card--explicit .info-card__prose {
  background: #ffffff;
  border-color: #e2e8f0;
  color: #1e293b;
}

/* ── Identity dl ─────────────────────────────────── */

.info-dl {
  margin: 0;
  display: grid;
  grid-template-columns: 7rem 1fr;
  gap: 0.3rem 0.7rem;
  font-size: 0.76rem;
  align-items: baseline;
}

.info-dl dt {
  font-size: 0.62rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #64748b;
}

.info-dl dd {
  margin: 0;
  color: #1e293b;
  word-break: break-word;
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  min-width: 0;
}

.info-dl dd code {
  font-family: ui-monospace, monospace;
  font-size: 0.72rem;
  background: transparent;
  padding: 0;
  color: #0f172a;
  word-break: break-all;
}

.info-dl dd code.uuid {
  font-size: 0.68rem;
  color: #64748b;
}

.info-dl__none {
  color: #94a3b8;
  font-style: italic;
  font-size: 0.72rem;
}

.de-name-inline {
  color: #047857;
  font-weight: 500;
}

/* ── Classification dl / counts ──────────────────── */

.class-dl {
  margin: 0 0 0.45rem;
  display: grid;
  grid-template-columns: 8rem 1fr;
  gap: 0.35rem 0.7rem;
  align-items: center;
}

.class-dl dt {
  font-size: 0.62rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #64748b;
}

.class-dl dd {
  margin: 0;
  color: #1e293b;
  font-size: 0.78rem;
  display: flex;
  align-items: center;
  gap: 0.45rem;
  flex-wrap: wrap;
}

.src-count {
  display: inline-block;
  min-width: 1.5rem;
  text-align: center;
  padding: 0.1rem 0.45rem;
  border-radius: 4px;
  font-size: 0.78rem;
  font-weight: 700;
  color: #0f172a;
  background: #f1f5f9;
}

.src-count--explicit {
  background: #d1fae5;
  color: #047857;
}

.src-count--inferred {
  background: #fef3c7;
  color: #92400e;
}

.info-dl__note {
  font-size: 0.68rem;
  color: #94a3b8;
  font-style: italic;
}

/* ── Confidence chip ─────────────────────────────── */

.conf-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.18rem 0.55rem;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 700;
  border: 1px solid transparent;
  line-height: 1;
}

.conf-chip--high {
  background: #d1fae5;
  color: #047857;
  border-color: #a7f3d0;
}

.conf-chip--mid {
  background: #fef3c7;
  color: #92400e;
  border-color: #fde68a;
}

.conf-chip--low {
  background: #fee2e2;
  color: #b91c1c;
  border-color: #fecaca;
}

.conf-chip--none {
  background: #f1f5f9;
  color: #64748b;
  border-color: #e2e8f0;
}

.conf-chip__pct {
  font-weight: 800;
}

.conf-chip__label {
  font-weight: 600;
  font-size: 0.62rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.conf-chip--sm {
  padding: 0.1rem 0.4rem;
  font-size: 0.65rem;
}

/* ── Evidence reasons list ───────────────────────── */

.reason-list {
  margin-top: 0.55rem;
  padding-top: 0.5rem;
  border-top: 1px dashed #e2e8f0;
}

.reason-list__title {
  font-size: 0.58rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #64748b;
  margin-bottom: 0.35rem;
}

.reason-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.15rem 0.55rem;
  padding: 0.35rem 0.55rem;
  margin-bottom: 0.3rem;
  border-radius: 6px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
}

.reason-row--explicit {
  background: #ecfdf5;
  border-color: #a7f3d0;
}

.reason-row--inferred {
  background: #fffbeb;
  border-color: #fde68a;
}

.reason-row__label {
  font-size: 0.74rem;
  font-weight: 700;
  color: #1e293b;
}

.reason-row__conf {
  font-size: 0.68rem;
  font-weight: 700;
  color: #475569;
  font-variant-numeric: tabular-nums;
}

.reason-row__desc {
  grid-column: 1 / -1;
  margin: 0.1rem 0 0;
  font-size: 0.68rem;
  color: #64748b;
  line-height: 1.4;
}

/* ── Lineage tables ──────────────────────────────── */

.lineage-table-wrap {
  overflow-x: auto;
  border: 1px solid #bfdbfe;
  border-radius: 6px;
  background: #fff;
}

.lineage-table-wrap--structured {
  border-color: #a7f3d0;
}

.lineage-table-wrap--inferred {
  border-color: #fde68a;
}

.lineage-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.76rem;
}

.lineage-table th {
  padding: 0.35rem 0.5rem;
  text-align: left;
  background: #eff6ff;
  font-weight: 700;
  font-size: 0.58rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #1d4ed8;
  border-bottom: 1px solid #bfdbfe;
}

.lineage-table-wrap--structured .lineage-table th {
  background: #ecfdf5;
  color: #047857;
  border-bottom-color: #a7f3d0;
}

.lineage-table-wrap--inferred .lineage-table th {
  background: #fffbeb;
  color: #92400e;
  border-bottom-color: #fde68a;
}

.lineage-table td {
  padding: 0.35rem 0.5rem;
  border-bottom: 1px solid #e2e8f0;
  vertical-align: top;
}

.lineage-table tr:last-child td {
  border-bottom: none;
}

.lineage-table code {
  font-family: ui-monospace, monospace;
  font-size: 0.72rem;
  background: transparent;
  border: none;
  padding: 0;
  color: #0f172a;
}

.src-id {
  font-size: 0.65rem;
  color: #94a3b8;
  margin-left: 0.2rem;
}

.src-uuid {
  font-family: ui-monospace, monospace;
  font-size: 0.6rem;
  color: #94a3b8;
  max-width: 10rem;
  word-break: break-all;
}

/* ── Semantic metadata ───────────────────────────── */

.semantic-dl {
  margin: 0;
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.2rem 0.55rem;
  font-size: 0.78rem;
}

.semantic-dl dt {
  font-weight: 700;
  font-size: 0.62rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #047857;
  padding-top: 0.15rem;
}

.semantic-dl dd {
  margin: 0;
  color: #1e293b;
  font-size: 0.78rem;
  padding: 0.15rem 0;
  border-bottom: 1px solid #dcfce7;
}

.info-card--semantic .semantic-dl dd {
  border-bottom-color: #ccfbf1;
}

.semantic-id {
  font-size: 0.68rem;
  color: #94a3b8;
  margin-left: 0.25rem;
}

.semantic-def {
  margin: 0.2rem 0 0;
  font-size: 0.72rem;
  color: #64748b;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}

.semantic-format {
  display: inline-block;
  margin-left: 0.35rem;
  font-size: 0.68rem;
  color: #64748b;
  font-family: ui-monospace, monospace;
}

.pv-section {
  margin-top: 0.55rem;
}

.pv-title {
  margin: 0 0 0.3rem;
  font-size: 0.6rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #047857;
}

.pv-list {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}

.pv-item {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  padding: 0.15rem 0.35rem;
  border-radius: 3px;
  background: #dcfce7;
  font-size: 0.68rem;
}

.pv-code {
  font-family: ui-monospace, monospace;
  font-weight: 600;
  color: #047857;
  background: transparent;
  border: none;
  padding: 0;
  font-size: 0.68rem;
}

.pv-meaning {
  color: #475569;
}

.pv-more {
  margin: 0.25rem 0 0;
  font-size: 0.65rem;
  color: #94a3b8;
}
</style>

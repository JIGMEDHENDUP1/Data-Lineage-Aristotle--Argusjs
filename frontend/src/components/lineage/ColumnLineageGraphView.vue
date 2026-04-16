<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import LoadingState from '@/components/feedback/LoadingState.vue'
import ApiErrorAlert from '@/components/feedback/ApiErrorAlert.vue'
import { fetchColumnLineageDetail } from '@/services/lineageApi'
import type { ColumnLineageDetailResponse, ColumnLineageEdge } from '@/types/columnLineageDetail'

const props = defineProps<{
  distributionId: string | null
  distributionName: string | null
}>()

const data = ref<ColumnLineageDetailResponse | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const includeInferred = ref(true)
const selectedColumn = ref<string | null>(null)
let requestGen = 0

async function loadData() {
  if (!props.distributionId) {
    data.value = null
    return
  }
  const gen = ++requestGen
  loading.value = true
  error.value = null
  try {
    const result = await fetchColumnLineageDetail({
      distributionId: props.distributionId,
      includeInferred: includeInferred.value,
    })
    if (gen === requestGen) {
      data.value = result
    }
  } catch (e) {
    if (gen === requestGen) {
      data.value = null
      error.value = e instanceof Error ? e.message : 'Failed to load column lineage'
    }
  } finally {
    if (gen === requestGen) loading.value = false
  }
}

watch(() => props.distributionId, () => {
  selectedColumn.value = null
  void loadData()
}, { immediate: true })

watch(includeInferred, () => void loadData())

function toggleColumn(path: string) {
  selectedColumn.value = selectedColumn.value === path ? null : path
}

// Group edges by target column
const edgesByTarget = computed(() => {
  const map = new Map<string, ColumnLineageEdge[]>()
  if (!data.value) return map
  for (const edge of data.value.edges) {
    const key = edge.targetLogicalPath
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(edge)
  }
  return map
})

// Edges for selected column
const selectedEdges = computed((): ColumnLineageEdge[] => {
  if (!selectedColumn.value) return []
  return edgesByTarget.value.get(selectedColumn.value) ?? []
})

// Stats
const explicitCount = computed(() =>
  data.value?.edges.filter(e => e.type === 'explicit').length ?? 0
)
const inferredCount = computed(() =>
  data.value?.edges.filter(e => e.type === 'inferred').length ?? 0
)

function confidenceLabel(c: number): string {
  if (c >= 0.9) return 'High'
  if (c >= 0.7) return 'Medium'
  if (c >= 0.5) return 'Low'
  return 'Very Low'
}

function confidenceColor(c: number): string {
  if (c >= 0.9) return '#059669'
  if (c >= 0.7) return '#d97706'
  if (c >= 0.5) return '#ea580c'
  return '#dc2626'
}
</script>

<template>
  <div class="clg" aria-label="Column lineage graph">
    <div class="clg__header">
      <h4 class="clg__title">Column Lineage</h4>
      <label class="clg__toggle">
        <input
          type="checkbox"
          v-model="includeInferred"
        />
        <span>Show inferred</span>
      </label>
    </div>

    <LoadingState v-if="loading" label="Loading column lineage…" />
    <ApiErrorAlert v-else-if="error" :message="error" :status="null" />

    <template v-else-if="data">
      <!-- Stats bar -->
      <div class="clg__stats">
        <span class="clg__stat">
          {{ data.columns.length }} column{{ data.columns.length === 1 ? '' : 's' }}
        </span>
        <span class="clg__stat clg__stat--explicit" v-if="explicitCount > 0">
          {{ explicitCount }} explicit
        </span>
        <span class="clg__stat clg__stat--inferred" v-if="inferredCount > 0">
          {{ inferredCount }} inferred
        </span>
        <span class="clg__stat" v-if="data.upstreamDistributions.length > 0">
          {{ data.upstreamDistributions.length }} upstream dist{{ data.upstreamDistributions.length === 1 ? '' : 's' }}
        </span>
      </div>

      <!-- Visual column graph -->
      <div class="clg__graph">
        <!-- Upstream distributions panel -->
        <div v-if="data.upstreamDistributions.length > 0" class="clg__upstream">
          <h5 class="clg__panel-title">Upstream</h5>
          <div
            v-for="ud in data.upstreamDistributions"
            :key="ud.id"
            class="clg__dist-card clg__dist-card--upstream"
          >
            <span class="clg__dist-name">{{ ud.name }}</span>
            <span class="clg__dist-meta">{{ ud.columnCount }} col{{ ud.columnCount === 1 ? '' : 's' }}</span>
          </div>
        </div>

        <!-- Target distribution columns -->
        <div class="clg__target">
          <h5 class="clg__panel-title">
            {{ distributionName ?? distributionId }}
          </h5>
          <div class="clg__col-list">
            <button
              v-for="col in data.columns"
              :key="col.ddepId"
              type="button"
              class="clg__col"
              :class="{
                'clg__col--selected': col.path === selectedColumn,
                'clg__col--has-explicit': col.hasExplicitLineage,
                'clg__col--has-inferred': !col.hasExplicitLineage && (edgesByTarget.get(col.path) ?? []).length > 0,
              }"
              @click="toggleColumn(col.path)"
            >
              <span class="clg__col-order">{{ col.order }}</span>
              <span class="clg__col-path">{{ col.path }}</span>
              <span class="clg__col-type">{{ col.type !== 'unknown' ? col.type : '' }}</span>
              <span v-if="col.hasExplicitLineage" class="clg__col-badge clg__col-badge--explicit" title="Has explicit lineage">●</span>
              <span v-else-if="(edgesByTarget.get(col.path) ?? []).length > 0" class="clg__col-badge clg__col-badge--inferred" title="Has inferred lineage">○</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Selected column detail -->
      <div v-if="selectedColumn" class="clg__detail">
        <h5 class="clg__detail-title">
          <code>{{ selectedColumn }}</code>
        </h5>

        <div v-if="selectedEdges.length === 0" class="clg__detail-empty">
          No column lineage for this field.
        </div>

        <div v-else class="clg__edges">
          <div
            v-for="(edge, i) in selectedEdges"
            :key="i"
            class="clg__edge"
            :class="{
              'clg__edge--explicit': edge.type === 'explicit',
              'clg__edge--inferred': edge.type === 'inferred',
            }"
          >
            <div class="clg__edge-header">
              <span
                class="clg__edge-type"
                :class="{
                  'clg__edge-type--explicit': edge.type === 'explicit',
                  'clg__edge-type--inferred': edge.type === 'inferred',
                }"
              >
                {{ edge.type === 'explicit' ? 'Explicit' : 'Inferred' }}
              </span>
              <span
                class="clg__edge-confidence"
                :style="{ color: confidenceColor(edge.confidence) }"
              >
                {{ confidenceLabel(edge.confidence) }} ({{ Math.round(edge.confidence * 100) }}%)
              </span>
            </div>

            <div class="clg__edge-mapping">
              <div class="clg__edge-source">
                <span class="clg__edge-label">From</span>
                <span class="clg__edge-dist">{{ edge.sourceDistributionName ?? '(unknown)' }}</span>
                <code class="clg__edge-col">{{ edge.sourceLogicalPath ?? '(unresolved)' }}</code>
              </div>
              <span class="clg__edge-arrow">→</span>
              <div class="clg__edge-target">
                <span class="clg__edge-label">To</span>
                <code class="clg__edge-col">{{ edge.targetLogicalPath }}</code>
              </div>
            </div>

            <div v-if="edge.reason" class="clg__edge-reason">
              Reason: {{ edge.reason }}
            </div>
          </div>
        </div>
      </div>

      <!-- No lineage message -->
      <div v-if="data.edges.length === 0 && !selectedColumn" class="clg__empty">
        No column lineage found for this distribution.
        <template v-if="!includeInferred">
          Try enabling "Show inferred" to see probable mappings.
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped>
.clg {
  margin-top: 0.75rem;
  padding: 0.75rem;
  background: var(--dl-surface, #fff);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: 8px;
}

.clg__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.5rem;
}

.clg__title {
  margin: 0;
  font-size: 0.6875rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--dl-text-muted, #64748b);
}

.clg__toggle {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.72rem;
  color: #64748b;
  cursor: pointer;
}

.clg__toggle input {
  cursor: pointer;
}

.clg__stats {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 0.65rem;
}

.clg__stat {
  font-size: 0.68rem;
  color: #64748b;
  padding: 0.15rem 0.4rem;
  border-radius: 3px;
  background: #f1f5f9;
}

.clg__stat--explicit {
  background: #d1fae5;
  color: #047857;
}

.clg__stat--inferred {
  background: #fef3c7;
  color: #92400e;
}

/* Graph layout */
.clg__graph {
  display: flex;
  gap: 1rem;
  margin-bottom: 0.65rem;
}

.clg__upstream {
  flex: 0 0 auto;
  min-width: 8rem;
}

.clg__target {
  flex: 1;
  min-width: 0;
}

.clg__panel-title {
  margin: 0 0 0.4rem;
  font-size: 0.6rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #94a3b8;
}

.clg__dist-card {
  padding: 0.4rem 0.55rem;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  margin-bottom: 0.35rem;
  background: #f8fafc;
}

.clg__dist-card--upstream {
  border-left: 3px solid #6366f1;
}

.clg__dist-name {
  display: block;
  font-size: 0.75rem;
  font-weight: 600;
  color: #0f172a;
}

.clg__dist-meta {
  font-size: 0.65rem;
  color: #94a3b8;
}

/* Column list */
.clg__col-list {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.clg__col {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.5rem;
  border: 1px solid #e2e8f0;
  border-radius: 4px;
  background: #fff;
  cursor: pointer;
  text-align: left;
  transition: background 0.1s, border-color 0.1s;
  font-size: 0.75rem;
}

.clg__col:hover {
  background: #f8fafc;
  border-color: #cbd5e1;
}

.clg__col--selected {
  background: #dbeafe;
  border-color: #3b82f6;
}

.clg__col--has-explicit {
  border-left: 3px solid #059669;
}

.clg__col--has-inferred {
  border-left: 3px dashed #d97706;
}

.clg__col-order {
  color: #94a3b8;
  font-size: 0.65rem;
  min-width: 1.2rem;
  text-align: right;
}

.clg__col-path {
  font-family: ui-monospace, monospace;
  font-weight: 600;
  color: #0f172a;
  flex: 1;
}

.clg__col-type {
  font-size: 0.65rem;
  color: #94a3b8;
}

.clg__col-badge {
  font-size: 0.75rem;
  line-height: 1;
}

.clg__col-badge--explicit {
  color: #059669;
}

.clg__col-badge--inferred {
  color: #d97706;
}

/* Edge detail */
.clg__detail {
  margin-top: 0.65rem;
  padding: 0.65rem;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
}

.clg__detail-title {
  margin: 0 0 0.45rem;
  font-size: 0.82rem;
}

.clg__detail-title code {
  font-family: ui-monospace, monospace;
  font-weight: 700;
  color: #0f172a;
  background: transparent;
  border: none;
  padding: 0;
}

.clg__detail-empty {
  font-size: 0.78rem;
  color: #94a3b8;
  font-style: italic;
}

.clg__edges {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.clg__edge {
  padding: 0.5rem 0.6rem;
  border-radius: 6px;
  border: 1px solid #e2e8f0;
  background: #fff;
}

.clg__edge--explicit {
  border-left: 3px solid #059669;
}

.clg__edge--inferred {
  border-left: 3px dashed #d97706;
}

.clg__edge-header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.35rem;
}

.clg__edge-type {
  font-size: 0.6rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  padding: 0.1rem 0.35rem;
  border-radius: 3px;
}

.clg__edge-type--explicit {
  background: #d1fae5;
  color: #047857;
}

.clg__edge-type--inferred {
  background: #fef3c7;
  color: #92400e;
}

.clg__edge-confidence {
  font-size: 0.72rem;
  font-weight: 600;
}

.clg__edge-mapping {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  font-size: 0.78rem;
}

.clg__edge-source,
.clg__edge-target {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
}

.clg__edge-label {
  font-size: 0.58rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #94a3b8;
}

.clg__edge-dist {
  font-size: 0.72rem;
  color: #475569;
}

.clg__edge-col {
  font-family: ui-monospace, monospace;
  font-size: 0.75rem;
  font-weight: 600;
  color: #0f172a;
  background: transparent;
  border: none;
  padding: 0;
}

.clg__edge-arrow {
  font-size: 1rem;
  color: #94a3b8;
  font-weight: 600;
}

.clg__edge-reason {
  margin-top: 0.3rem;
  font-size: 0.68rem;
  color: #94a3b8;
  font-style: italic;
}

.clg__empty {
  padding: 0.5rem 0;
  font-size: 0.82rem;
  color: #94a3b8;
}
</style>

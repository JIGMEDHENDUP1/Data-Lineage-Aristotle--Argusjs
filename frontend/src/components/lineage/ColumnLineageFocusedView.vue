<script setup lang="ts">
import { computed } from 'vue'
import ApiErrorAlert from '@/components/feedback/ApiErrorAlert.vue'
import LoadingState from '@/components/feedback/LoadingState.vue'
import {
  datasetNameMapFromColumnResponse,
  formatColumnEdgeEndpoints,
} from '@/lib/columnLineageLabels'
import {
  columnLineageProvenance,
  formatConfidencePercent01,
  formatIsoDateTimeShort,
  formatUpdatedBy,
} from '@/lib/lineageEvidenceAuditUi'
import type { ColumnLineageResponse } from '@/types/lineage'

const props = defineProps<{
  data: ColumnLineageResponse | null
  loading: boolean
  error: string | null
  errorStatus: number | null
}>()

const nameMap = computed(() =>
  props.data ? datasetNameMapFromColumnResponse(props.data) : new Map<string, string>()
)

const edgeRows = computed(() => {
  if (!props.data) return []
  return props.data.columnEdges.map((e) => ({
    id: e.id,
    ...formatColumnEdgeEndpoints(e, nameMap.value),
    transform: e.transformOperation,
    evidence: e.evidenceType,
    provenance: columnLineageProvenance(e.evidenceType),
    confidencePct: formatConfidencePercent01(e.confidenceScore),
    lastUpdated: formatIsoDateTimeShort(e.lastUpdated),
    updatedBy: formatUpdatedBy(e.updatedBy),
  }))
})
</script>

<template>
  <div class="focused" aria-label="Column lineage for selected field">
    <h4 class="focused__title">Column lineage</h4>

    <LoadingState v-if="loading" label="Loading column lineage…" />

    <ApiErrorAlert v-else-if="error" :message="error" :status="errorStatus" />

    <template v-else-if="data">
      <p class="meta">
        <span class="label">Center</span>
        <span class="mono">{{ data.center.datasetId }} · {{ data.center.fieldPath }}</span>
      </p>
      <p class="meta meta--sub">
        Direction {{ data.direction }} · degree {{ data.degree }} ·
        {{ data.columnEdges.length }} edge{{ data.columnEdges.length === 1 ? '' : 's' }}
      </p>

      <section v-if="data.warnings.length > 0" class="warn">
        <ul>
          <li v-for="(w, i) in data.warnings" :key="i">{{ w.message }}</li>
        </ul>
      </section>

      <div v-if="edgeRows.length === 0" class="empty" role="status">
        No column edges in this neighborhood for the current direction and degree.
      </div>

      <div v-else class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th scope="col">From</th>
              <th scope="col">To</th>
              <th scope="col">Transform</th>
              <th scope="col">Evidence</th>
              <th scope="col">Provenance</th>
              <th scope="col">Confidence</th>
              <th scope="col">Updated</th>
              <th scope="col">By</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in edgeRows" :key="row.id">
              <td class="mono cell">{{ row.fromLabel }}</td>
              <td class="mono cell">{{ row.toLabel }}</td>
              <td>{{ row.transform ?? '—' }}</td>
              <td>{{ row.evidence }}</td>
              <td>{{ row.provenance }}</td>
              <td>{{ row.confidencePct }}</td>
              <td class="mono cell-sm">{{ row.lastUpdated }}</td>
              <td class="cell-sm">{{ row.updatedBy }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

<style scoped>
.focused {
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: 1px solid #e2e8f0;
}

.focused__title {
  margin: 0 0 0.45rem;
  font-size: 0.6875rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--dl-heading, #0f172a);
}

.meta {
  margin: 0 0 0.25rem;
  font-size: 0.88rem;
  color: #334155;
}

.meta--sub {
  font-size: 0.8rem;
  color: #64748b;
  margin-bottom: 0.65rem;
}

.meta .label {
  font-weight: 600;
  margin-right: 0.35rem;
}

.mono {
  font-family: ui-monospace, monospace;
  font-size: 0.8rem;
}

.warn {
  margin: 0 0 0.65rem;
  padding: 0.5rem 0.65rem;
  border-radius: 6px;
  background: #fffbeb;
  border: 1px solid #fde68a;
  font-size: 0.8rem;
  color: #92400e;
}

.warn ul {
  margin: 0;
  padding-left: 1.1rem;
}

.empty {
  font-size: 0.88rem;
  color: #64748b;
  padding: 0.5rem 0;
}

.table-wrap {
  overflow-x: auto;
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: var(--dl-radius-sm, 6px);
  background: var(--dl-surface, #fff);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
}

th,
td {
  padding: 0.45rem 0.7rem;
  text-align: left;
  border-bottom: 1px solid var(--dl-border, #e2e8f0);
  vertical-align: top;
}

th {
  background: var(--dl-surface-inset, #f1f5f9);
  font-weight: 700;
  color: var(--dl-heading, #0f172a);
  font-size: 0.6875rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

thead th {
  border-bottom: 2px solid var(--dl-border-strong, #cbd5e1);
}

tbody tr:nth-child(even) td {
  background: rgba(248, 250, 252, 0.65);
}

tr:last-child td {
  border-bottom: none;
}

tbody tr:hover td {
  background: var(--dl-accent-soft, #eff6ff);
}

.cell {
  max-width: 14rem;
  word-break: break-word;
}

.cell-sm {
  font-size: 0.78rem;
  max-width: 9rem;
  word-break: break-word;
}
</style>

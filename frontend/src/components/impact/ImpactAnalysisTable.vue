<script setup lang="ts">
import type { ImpactRowDto } from '@/types/lineage'

export type ImpactTableVariant = 'results' | 'api-empty' | 'filter-empty'

defineProps<{
  rows: ImpactRowDto[]
  variant: ImpactTableVariant
  /** Total reachable entities from API (excluding center), for summary copy. */
  apiTotal: number
  /** Rows returned in the last response (before client filter). */
  apiRowCount: number
  filterQueryTrimmed: string
}>()
</script>

<template>
  <div class="panel">
    <div v-if="variant === 'api-empty'" class="empty" role="status">
      <h3 class="empty__title">No impacted datasets</h3>
      <p class="empty__text">
        Nothing in the registry is reachable from this center within the selected hop limit and
        direction. Try another center, switch upstream vs downstream, or increase the degree.
      </p>
    </div>

    <div v-else-if="variant === 'filter-empty'" class="empty empty--muted" role="status">
      <h3 class="empty__title">No matching rows</h3>
      <p class="empty__text">
        No results match <span class="mono">"{{ filterQueryTrimmed }}"</span>. Clear the filter or
        try different keywords (id, name, or path).
      </p>
    </div>

    <template v-else>
      <div class="summary" aria-live="polite">
        <span>
          Showing <strong>{{ rows.length }}</strong>
          <template v-if="apiRowCount !== rows.length">
            of <strong>{{ apiRowCount }}</strong> loaded
          </template>
          <template v-else> row{{ rows.length === 1 ? '' : 's' }}</template>
        </span>
        <span class="summary__meta">
          · {{ apiTotal }} reachable in graph (within degree & direction)
        </span>
      </div>

      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Dataset id</th>
              <th scope="col" class="num">Hop</th>
              <th scope="col">Path</th>
              <th scope="col">Registry</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in rows" :key="row.entity.id + '-' + i">
              <td class="cell-name">{{ row.entity.name }}</td>
              <td class="mono cell-id">{{ row.entity.id }}</td>
              <td class="num">{{ row.hop }}</td>
              <td class="cell-path">{{ row.pathSummary }}</td>
              <td>
                <span :class="row.entity.exists ? 'pill pill--ok' : 'pill pill--warn'">
                  {{ row.entity.exists ? 'Known' : 'Placeholder' }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>

<style scoped>
.panel {
  margin-top: 0.85rem;
  background: var(--dl-surface, #fff);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: var(--dl-radius-md, 10px);
  padding: 0.85rem 1rem 1rem;
  box-shadow: var(--dl-shadow-card, 0 1px 2px rgba(15, 23, 42, 0.04));
}

.empty {
  padding: 1.35rem 1rem;
  text-align: center;
  max-width: 36rem;
  margin: 0 auto;
}

.empty--muted .empty__title {
  color: var(--dl-text-muted, #64748b);
}

.empty__title {
  margin: 0 0 0.4rem;
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--dl-heading, #0f172a);
}

.empty__text {
  margin: 0;
  font-size: 0.875rem;
  line-height: 1.55;
  color: var(--dl-text-muted, #64748b);
}

.summary {
  margin-bottom: 0.65rem;
  padding: 0.45rem 0.55rem;
  font-size: 0.8125rem;
  color: var(--dl-text, #334155);
  background: var(--dl-surface-muted, #f8fafc);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: var(--dl-radius-sm, 6px);
}

.summary__meta {
  color: var(--dl-text-muted, #64748b);
}

.table-wrap {
  overflow-x: auto;
  border-radius: var(--dl-radius-sm, 6px);
  border: 1px solid var(--dl-border, #e2e8f0);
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
  padding: 0.5rem 0.85rem;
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
  white-space: nowrap;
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

tr:hover td {
  background: var(--dl-accent-soft, #eff6ff);
}

.num {
  text-align: right;
  white-space: nowrap;
  width: 3.5rem;
}

.cell-name {
  font-weight: 600;
  color: var(--dl-heading, #0f172a);
  max-width: 14rem;
}

.cell-id {
  max-width: 12rem;
  word-break: break-all;
  color: var(--dl-text, #334155);
}

.cell-path {
  color: var(--dl-text-muted, #64748b);
  min-width: 12rem;
}

.mono {
  font-family: ui-monospace, monospace;
  font-size: 0.78rem;
}

.pill {
  display: inline-block;
  font-size: 0.6875rem;
  font-weight: 700;
  padding: 0.2rem 0.5rem;
  border-radius: var(--dl-radius-sm, 6px);
  border: 1px solid transparent;
}

.pill--ok {
  background: #dcfce7;
  color: #14532d;
  border-color: rgba(22, 101, 52, 0.2);
}

.pill--warn {
  background: #ffedd5;
  color: #9a3412;
  border-color: rgba(154, 52, 18, 0.2);
}
</style>

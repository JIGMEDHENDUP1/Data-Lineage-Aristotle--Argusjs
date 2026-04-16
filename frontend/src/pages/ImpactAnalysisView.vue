<script setup lang="ts">
import { computed, ref } from 'vue'
import ApiErrorAlert from '@/components/feedback/ApiErrorAlert.vue'
import LoadingState from '@/components/feedback/LoadingState.vue'
import { useImpactAnalysis } from '@/composables/useImpactAnalysis'
import type { EntitySummaryDto } from '@/types/entity'
import type { ImpactRowDto } from '@/types/lineage'

const {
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
} = useImpactAnalysis()

// ── Search bar state ────────────────────────────────────
const searchQuery = ref('')
const searchOpen = ref(false)
const searchFocused = ref(false)

const searchFiltered = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return centerOptions.value.slice(0, 30)
  return centerOptions.value.filter(
    e => e.name.toLowerCase().includes(q) || e.id.toLowerCase().includes(q)
  ).slice(0, 30)
})

const selectedEntity = computed(() =>
  centerOptions.value.find((e) => e.id === center.value)
)

const searchDisplay = computed(() => {
  if (searchFocused.value) return searchQuery.value
  const sel = selectedEntity.value
  return sel ? `${sel.name} (${sel.id})` : center.value || ''
})

function onSearchFocus() {
  searchFocused.value = true
  searchQuery.value = ''
  searchOpen.value = true
}

function onSearchBlur() {
  setTimeout(() => {
    searchFocused.value = false
    searchOpen.value = false
    searchQuery.value = ''
  }, 200)
}

function onSearchInput(ev: Event) {
  searchQuery.value = (ev.target as HTMLInputElement).value
  searchOpen.value = true
}

function pickEntity(entity: EntitySummaryDto) {
  center.value = entity.id
  searchOpen.value = false
  searchFocused.value = false
  searchQuery.value = ''
}

// ── Grouped rows by hop ─────────────────────────────────
const groupedByHop = computed(() => {
  const map = new Map<number, ImpactRowDto[]>()
  for (const row of filteredRows.value) {
    let arr = map.get(row.hop)
    if (!arr) { arr = []; map.set(row.hop, arr) }
    arr.push(row)
  }
  const groups = [...map.entries()].sort(([a], [b]) => a - b)
  return groups.map(([hop, rows]) => ({ hop, rows, count: rows.length }))
})

// ── Type helpers ────────────────────────────────────────
function typeLabel(type: string): string {
  if (type === 'DATASET') return 'Dataset'
  if (type === 'DISTRIBUTION') return 'Distribution'
  if (type === 'DATAELEMENT') return 'Data Element'
  return type
}

function typeClass(type: string): string {
  return `type-badge--${type.toLowerCase()}`
}

const filterTrimmed = computed(() => filterQuery.value.trim())
</script>

<template>
  <div class="page">
    <header class="page__header">
      <h1 class="page__title">Impact Analysis</h1>
      <p class="page__lead">
        Discover which datasets and distributions are affected when a dataset changes.
        Select a center entity and a direction to see the full propagation chain.
      </p>
    </header>

    <!-- Toolbar -->
    <div class="toolbar">
      <!-- Search bar -->
      <div class="tb-field tb-field--search">
        <label class="tb-label" for="impact-search">Center entity</label>
        <div class="search-wrap">
          <div class="search-row">
            <span class="search-icon">&#128269;</span>
            <input
              id="impact-search"
              type="text"
              class="search-input"
              :value="searchDisplay"
              :disabled="impactLoading"
              placeholder="Search datasets, distributions…"
              autocomplete="off"
              @focus="onSearchFocus"
              @blur="onSearchBlur"
              @input="onSearchInput"
            />
            <span v-if="selectedEntity && !searchFocused" class="search-badge" :class="typeClass(selectedEntity.type)">
              {{ typeLabel(selectedEntity.type) }}
            </span>
          </div>
          <div v-if="searchOpen && !impactLoading" class="dropdown">
            <div v-if="searchFiltered.length === 0" class="dropdown__empty">No results</div>
            <button
              v-for="item in searchFiltered"
              :key="item.id"
              type="button"
              class="dropdown__item"
              :class="{ 'dropdown__item--active': item.id === center }"
              @mousedown.prevent="pickEntity(item)"
            >
              <span class="dropdown__name">{{ item.name }}</span>
              <span class="dropdown__meta">
                <span class="type-badge" :class="typeClass(item.type)">{{ typeLabel(item.type) }}</span>
                <span class="dropdown__id">{{ item.id }}</span>
              </span>
            </button>
          </div>
        </div>
      </div>

      <!-- Direction toggle -->
      <div class="tb-field">
        <span class="tb-label">Direction</span>
        <div class="toggle">
          <button
            type="button"
            class="toggle__btn"
            :class="{ 'toggle__btn--active': direction === 'UPSTREAM' }"
            :disabled="impactLoading"
            @click="direction = 'UPSTREAM'"
          >
            &#8593; Upstream
          </button>
          <button
            type="button"
            class="toggle__btn"
            :class="{ 'toggle__btn--active': direction === 'DOWNSTREAM' }"
            :disabled="impactLoading"
            @click="direction = 'DOWNSTREAM'"
          >
            &#8595; Downstream
          </button>
        </div>
        <span class="tb-hint">{{ direction === 'UPSTREAM' ? 'What feeds into this entity?' : 'What does this entity feed?' }}</span>
      </div>

      <!-- Depth -->
      <div class="tb-field tb-field--sm">
        <label class="tb-label" for="impact-degree">Depth</label>
        <select id="impact-degree" v-model="degree" class="tb-select" :disabled="impactLoading">
          <option value="1">1 hop</option>
          <option value="2">2 hops</option>
          <option value="3PLUS">3+ hops</option>
        </select>
      </div>

      <!-- Filter -->
      <div class="tb-field tb-field--filter">
        <label class="tb-label" for="impact-filter">Filter</label>
        <input
          id="impact-filter"
          v-model="filterQuery"
          type="search"
          class="tb-input"
          placeholder="Filter results…"
          :disabled="impactLoading"
          autocomplete="off"
        />
      </div>

      <div class="tb-field tb-field--action">
        <button type="button" class="tb-btn" :disabled="impactLoading" @click="refresh">
          Refresh
        </button>
      </div>
    </div>

    <!-- Error / Loading -->
    <ApiErrorAlert v-if="impactError" class="alert" :message="impactError" :status="impactErrorStatus" />
    <LoadingState v-else-if="impactLoading" class="state" label="Analysing impact…" />

    <!-- Results -->
    <template v-else-if="impactData">
      <!-- Summary cards -->
      <div class="summary-cards">
        <div class="scard">
          <div class="scard__value">{{ impactSummary.total }}</div>
          <div class="scard__label">Affected entities</div>
        </div>
        <div class="scard scard--dataset">
          <div class="scard__value">{{ impactSummary.datasets }}</div>
          <div class="scard__label">Datasets</div>
        </div>
        <div class="scard scard--dist">
          <div class="scard__value">{{ impactSummary.distributions }}</div>
          <div class="scard__label">Distributions</div>
        </div>
        <div class="scard scard--depth">
          <div class="scard__value">{{ impactSummary.maxHop }}</div>
          <div class="scard__label">Max depth</div>
        </div>
      </div>

      <!-- Truncation warning -->
      <div v-if="isTruncated" class="banner">
        <strong>Truncated</strong> — showing {{ impactData.rows.length }} of {{ impactData.total }} entities.
      </div>

      <!-- Warnings -->
      <div v-if="impactData.warnings.length > 0" class="warnings">
        <p v-for="(w, i) in impactData.warnings" :key="i" class="warn-item">{{ w.message }}</p>
      </div>

      <!-- Empty state -->
      <div v-if="filteredRows.length === 0" class="empty-state">
        <h3 class="empty-state__title">
          {{ filterTrimmed ? 'No matching results' : 'No impacted entities' }}
        </h3>
        <p class="empty-state__text">
          {{ filterTrimmed
            ? `Nothing matches "${filterTrimmed}". Try different keywords.`
            : 'No entities are reachable from this center within the selected depth and direction. Try a different center, switch direction, or increase depth.'
          }}
        </p>
      </div>

      <!-- Propagation table grouped by hop -->
      <div v-else class="results">
        <div class="results__header">
          <span>{{ filteredRows.length }} result{{ filteredRows.length === 1 ? '' : 's' }}</span>
          <span class="results__sub">
            {{ direction === 'UPSTREAM' ? 'upstream sources' : 'downstream consumers' }}
            from <strong>{{ selectedEntity?.name ?? center }}</strong>
          </span>
        </div>

        <div v-for="group in groupedByHop" :key="group.hop" class="hop-group">
          <div class="hop-group__header">
            <span class="hop-group__badge">Hop {{ group.hop }}</span>
            <span class="hop-group__count">{{ group.count }} entit{{ group.count === 1 ? 'y' : 'ies' }}</span>
            <span class="hop-group__desc">
              {{ direction === 'UPSTREAM'
                ? `${group.hop} step${group.hop === 1 ? '' : 's'} before this entity`
                : `${group.hop} step${group.hop === 1 ? '' : 's'} after this entity`
              }}
            </span>
          </div>

          <div class="hop-group__table-wrap">
            <table class="impact-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>ID</th>
                  <th>Propagation path</th>
                  <th>Registry</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in group.rows" :key="row.entity.id">
                  <td class="cell-name">{{ row.entity.name }}</td>
                  <td>
                    <span class="type-badge" :class="typeClass(row.entity.type)">
                      {{ typeLabel(row.entity.type) }}
                    </span>
                  </td>
                  <td class="cell-id">{{ row.entity.id }}</td>
                  <td class="cell-path">{{ row.pathSummary }}</td>
                  <td>
                    <span :class="row.entity.exists ? 'reg-badge reg-badge--ok' : 'reg-badge reg-badge--warn'">
                      {{ row.entity.exists ? 'Known' : 'Placeholder' }}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page__header { margin-bottom: 0.85rem; }

.page__title {
  font-size: 1.5rem;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--dl-heading, #0f172a);
  margin: 0 0 0.35rem;
}

.page__lead {
  margin: 0;
  color: var(--dl-text-muted, #64748b);
  line-height: 1.55;
  max-width: 72ch;
  font-size: 0.875rem;
}

.alert, .state { margin-top: 1rem; }

/* ── Toolbar ─────────────────────────────────── */

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 0;
  row-gap: 0.65rem;
  padding: 0.65rem 0.85rem;
  background: linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%);
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  box-shadow: 0 1px 0 #fff inset, 0 1px 2px rgba(15, 23, 42, 0.05);
}

.tb-field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  min-width: 10rem;
  padding: 0 0.75rem;
  border-left: 1px solid #e2e8f0;
}

.tb-field:first-child { border-left: none; padding-left: 0.35rem; }
.tb-field:last-child { padding-right: 0.35rem; }
.tb-field--search { flex: 1; min-width: 16rem; }
.tb-field--sm { min-width: 7rem; }
.tb-field--filter { flex: 0.5; min-width: 10rem; }
.tb-field--action { min-width: auto; justify-content: flex-end; padding-top: 1rem; }

.tb-label {
  font-size: 0.65rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #64748b;
}

.tb-hint {
  font-size: 0.6rem;
  color: #94a3b8;
}

.tb-select, .tb-input {
  min-height: 2.1rem;
  padding: 0.35rem 0.5rem;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  font-size: 0.82rem;
  background: #fff;
  color: #0f172a;
}

.tb-input::placeholder { color: #94a3b8; }

.tb-btn {
  min-height: 2.1rem;
  padding: 0.35rem 0.85rem;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #fff;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  color: #334155;
}

.tb-btn:hover:not(:disabled) { background: #eff6ff; border-color: rgba(37, 99, 235, 0.35); color: #1d4ed8; }
.tb-btn:disabled { opacity: 0.6; cursor: not-allowed; }

/* Toggle */
.toggle { display: inline-flex; min-height: 2.1rem; border-radius: 6px; border: 1px solid #cbd5e1; overflow: hidden; background: #fff; }
.toggle__btn { padding: 0.35rem 0.7rem; border: none; background: transparent; font-size: 0.78rem; font-weight: 500; cursor: pointer; color: #64748b; }
.toggle__btn + .toggle__btn { border-left: 1px solid #e2e8f0; }
.toggle__btn:hover:not(:disabled) { background: #f8fafc; color: #0f172a; }
.toggle__btn--active { background: #eff6ff; color: #1d4ed8; font-weight: 600; }

/* Search bar */
.search-wrap { position: relative; }
.search-row { display: flex; align-items: center; min-height: 2.1rem; border-radius: 6px; border: 1px solid #cbd5e1; background: #fff; overflow: hidden; }
.search-row:focus-within { border-color: #2563eb; box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.15); }
.search-icon { padding: 0 0 0 0.5rem; font-size: 0.75rem; color: #94a3b8; }
.search-input { flex: 1; border: none; outline: none; background: transparent; padding: 0.35rem 0.45rem; font-size: 0.82rem; color: #0f172a; }
.search-input::placeholder { color: #94a3b8; }
.search-badge { flex-shrink: 0; padding: 0.1rem 0.4rem; margin-right: 0.35rem; border-radius: 3px; font-size: 0.55rem; font-weight: 700; text-transform: uppercase; }

.dropdown { position: absolute; top: 100%; left: 0; right: 0; z-index: 300; margin-top: 3px; max-height: 18rem; overflow-y: auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; box-shadow: 0 8px 30px rgba(15, 23, 42, 0.12); }
.dropdown__empty { padding: 0.75rem; text-align: center; font-size: 0.78rem; color: #94a3b8; }
.dropdown__item { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; width: 100%; padding: 0.4rem 0.7rem; border: none; border-bottom: 1px solid #f8fafc; background: transparent; cursor: pointer; text-align: left; font-size: 0.78rem; }
.dropdown__item:hover { background: #eff6ff; }
.dropdown__item--active { background: #dbeafe; font-weight: 600; }
.dropdown__name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #0f172a; }
.dropdown__meta { display: flex; align-items: center; gap: 0.4rem; flex-shrink: 0; }
.dropdown__id { font-family: monospace; font-size: 0.68rem; color: #94a3b8; }

/* ── Summary cards ───────────────────────────── */

.summary-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr));
  gap: 0.65rem;
  margin: 1rem 0;
}

.scard {
  padding: 0.85rem 1rem;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  text-align: center;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}

.scard__value { font-size: 1.75rem; font-weight: 700; color: #0f172a; line-height: 1.1; }
.scard__label { font-size: 0.7rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; margin-top: 0.25rem; }

.scard--dataset { border-left: 3px solid #3b82f6; }
.scard--dataset .scard__value { color: #1d4ed8; }
.scard--dist { border-left: 3px solid #6366f1; }
.scard--dist .scard__value { color: #4338ca; }
.scard--depth { border-left: 3px solid #f59e0b; }
.scard--depth .scard__value { color: #b45309; }

/* ── Results ─────────────────────────────────── */

.banner { margin: 0.75rem 0; padding: 0.55rem 0.85rem; border-radius: 8px; background: #fffbeb; border: 1px solid #fde68a; font-size: 0.82rem; color: #92400e; }
.warnings { margin: 0.5rem 0; }
.warn-item { margin: 0.15rem 0; font-size: 0.78rem; color: #b45309; }

.empty-state { margin: 2rem 0; text-align: center; }
.empty-state__title { margin: 0 0 0.35rem; font-size: 1rem; font-weight: 600; color: #0f172a; }
.empty-state__text { margin: 0; font-size: 0.875rem; color: #64748b; max-width: 36rem; margin-inline: auto; }

.results__header { margin: 0.75rem 0 0.5rem; font-size: 0.82rem; color: #334155; }
.results__sub { color: #64748b; margin-left: 0.3rem; }
.results__sub strong { color: #0f172a; }

/* ── Hop groups ──────────────────────────────── */

.hop-group { margin-bottom: 1rem; }

.hop-group__header {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0;
  border-bottom: 2px solid #e2e8f0;
  margin-bottom: 0;
}

.hop-group__badge {
  display: inline-block;
  padding: 0.2rem 0.55rem;
  border-radius: 999px;
  background: #0f172a;
  color: #fff;
  font-size: 0.68rem;
  font-weight: 700;
}

.hop-group__count { font-size: 0.78rem; font-weight: 600; color: #0f172a; }
.hop-group__desc { font-size: 0.72rem; color: #94a3b8; }

.hop-group__table-wrap {
  overflow-x: auto;
  border: 1px solid #e2e8f0;
  border-top: none;
  border-radius: 0 0 8px 8px;
}

.impact-table { width: 100%; border-collapse: collapse; font-size: 0.8rem; }

.impact-table th {
  padding: 0.45rem 0.7rem;
  text-align: left;
  background: #f8fafc;
  font-weight: 700;
  font-size: 0.65rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #0f172a;
  border-bottom: 1px solid #e2e8f0;
}

.impact-table td {
  padding: 0.45rem 0.7rem;
  border-bottom: 1px solid #f1f5f9;
  vertical-align: middle;
}

.impact-table tbody tr:hover td { background: #eff6ff; }
.impact-table tbody tr:last-child td { border-bottom: none; }

.cell-name { font-weight: 600; color: #0f172a; max-width: 16rem; }
.cell-id { font-family: monospace; font-size: 0.72rem; color: #64748b; }
.cell-path { font-size: 0.72rem; color: #94a3b8; max-width: 22rem; word-break: break-word; }

/* ── Type badges ─────────────────────────────── */

.type-badge {
  display: inline-block;
  font-size: 0.6rem;
  font-weight: 700;
  padding: 0.12rem 0.4rem;
  border-radius: 3px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.type-badge--dataset { background: #dbeafe; color: #1d4ed8; }
.type-badge--distribution { background: #e0e7ff; color: #4338ca; }
.type-badge--dataelement { background: #d1fae5; color: #047857; }

.reg-badge {
  display: inline-block;
  font-size: 0.65rem;
  font-weight: 700;
  padding: 0.15rem 0.4rem;
  border-radius: 4px;
}

.reg-badge--ok { background: #dcfce7; color: #14532d; }
.reg-badge--warn { background: #ffedd5; color: #9a3412; }
</style>

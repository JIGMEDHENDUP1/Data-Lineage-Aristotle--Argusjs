<script setup lang="ts">
import { computed, ref } from 'vue'
import type { EntitySummaryDto, EntityType } from '@/types/entity'
import type { LineageDirection } from '@/types/lineage'
import type { LineageDegreeParam } from '@/services/lineageApi'

const center = defineModel<string>('center', { required: true })
const direction = defineModel<LineageDirection>('direction', { required: true })
const degree = defineModel<LineageDegreeParam>('degree', { required: true })

const props = defineProps<{
  centerOptions: EntitySummaryDto[]
  /** True while the lineage graph is loading (disables direction/depth/refresh). */
  loading?: boolean
  /** True while search results are being fetched. Shown as inline indicator. */
  searchLoading?: boolean
  /** Callback to search on demand */
  searchOnDemand?: (query: string) => void
  /** Callback when user finishes searching (blur) */
  searchOnBlur?: () => void
}>()

const emit = defineEmits<{
  refresh: []
  selectCenter: [id: string, type: EntityType]
}>()

// ── Search state ────────────────────────────────────────
const localInput = ref('')
const dropdownOpen = ref(false)
const inputFocused = ref(false)

const selectedEntity = computed(() =>
  props.centerOptions.find((e) => e.id === center.value)
)

const displayValue = computed(() => {
  if (inputFocused.value) return localInput.value
  const sel = selectedEntity.value
  return sel ? `${sel.name} (${sel.id})` : center.value || ''
})

const filteredResults = computed(() => {
  const q = localInput.value.trim().toLowerCase()
  let filtered = props.centerOptions
  if (q) {
    filtered = filtered.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q) ||
        e.type.toLowerCase().includes(q)
    )
  }
  return filtered.slice(0, 50)
})

const groupedResults = computed(() => {
  const groups: Array<{ type: EntityType; label: string; items: EntitySummaryDto[] }> = []
  const typeOrder: Array<{ type: EntityType; label: string }> = [
    { type: 'DATASET', label: 'Datasets' },
    { type: 'DISTRIBUTION', label: 'Distributions' },
    { type: 'DATAELEMENT', label: 'Data Elements' },
  ]
  for (const { type, label } of typeOrder) {
    const items = filteredResults.value.filter((e) => e.type === type)
    if (items.length > 0) {
      groups.push({ type, label, items })
    }
  }
  return groups
})

const totalResults = computed(() => filteredResults.value.length)

function onFocus() {
  inputFocused.value = true
  localInput.value = ''
  dropdownOpen.value = true

  if (props.searchOnDemand) {
    props.searchOnDemand('')
  }
}

function onBlur() {
  setTimeout(() => {
    inputFocused.value = false
    dropdownOpen.value = false
    localInput.value = ''
    if (props.searchOnBlur) {
      props.searchOnBlur()
    }
  }, 200)
}

let searchDebounceTimer: ReturnType<typeof setTimeout> = 0 as unknown as ReturnType<typeof setTimeout>

function onInput(ev: Event) {
  const value = (ev.target as HTMLInputElement).value
  localInput.value = value
  dropdownOpen.value = true

  if (props.searchOnDemand) {
    clearTimeout(searchDebounceTimer)
    const q = value.trim()
    searchDebounceTimer = window.setTimeout(() => {
      props.searchOnDemand!(q)
    }, 300)
  }
}

function pickEntity(entity: EntitySummaryDto) {
  center.value = entity.id
  emit('selectCenter', entity.id, entity.type)
  dropdownOpen.value = false
  inputFocused.value = false
  localInput.value = ''
}

const TYPE_COLORS: Record<string, { bg: string; fg: string }> = {
  DATASET: { bg: '#dbeafe', fg: '#1d4ed8' },
  DISTRIBUTION: { bg: '#e0e7ff', fg: '#4338ca' },
  DATAELEMENT: { bg: '#d1fae5', fg: '#047857' },
}

function typeStyle(type: string) {
  const c = TYPE_COLORS[type] ?? { bg: '#f1f5f9', fg: '#475569' }
  return { background: c.bg, color: c.fg }
}

function typeLabel(type: string): string {
  if (type === 'DATASET') return 'Dataset'
  if (type === 'DISTRIBUTION') return 'Distribution'
  if (type === 'DATAELEMENT') return 'Data Element'
  return type
}
</script>

<template>
  <div class="toolbar" role="region" aria-label="Lineage graph filters">
    <!-- Search bar -->
    <div class="field field--search">
      <label class="label" for="lineage-search">Search entities</label>
      <div class="search-wrap">
        <div class="search-input-row">
          <span class="search-icon">&#128269;</span>
          <!--
            IMPORTANT: The search input is NEVER disabled.
            Previously `:disabled="loading"` caused the browser to fire blur
            when searchLoading went true, which collapsed the dropdown instantly.
          -->
          <input
            id="lineage-search"
            type="text"
            class="search-input"
            :value="displayValue"
            placeholder="Search datasets, distributions, data elements…"
            autocomplete="off"
            @focus="onFocus"
            @blur="onBlur"
            @input="onInput"
          />
          <span v-if="selectedEntity && !inputFocused" class="search-type-badge" :style="typeStyle(selectedEntity.type)">
            {{ typeLabel(selectedEntity.type) }}
          </span>
        </div>

        <!--
          Dropdown stays open as long as the input is focused (dropdownOpen).
          Loading state is shown INSIDE the dropdown, not by hiding it.
        -->
        <div v-if="dropdownOpen" class="dropdown">
          <!-- Loading with no results yet -->
          <div v-if="searchLoading && totalResults === 0" class="dropdown__loading">
            <span class="dropdown__spinner"></span>
            Searching…
          </div>
          <!-- No results after search completed -->
          <div v-else-if="totalResults === 0 && localInput.trim() && !searchLoading" class="dropdown__empty">
            No results for "{{ localInput }}"
          </div>
          <!-- No metadata at all -->
          <div v-else-if="totalResults === 0 && !localInput.trim() && !searchLoading" class="dropdown__empty">
            No metadata found. Check that your Aristotle instance is running.
          </div>
          <!-- Results -->
          <div v-else>
            <div v-if="searchLoading" class="dropdown__loading-bar"></div>
            <div v-for="group in groupedResults" :key="group.type" class="dropdown__group">
              <div class="dropdown__group-header">
                <span class="dropdown__group-badge" :style="typeStyle(group.type)">{{ group.label }}</span>
                <span class="dropdown__group-count">{{ group.items.length }}</span>
              </div>
              <button
                v-for="item in group.items"
                :key="item.id"
                type="button"
                class="dropdown__item"
                :class="{ 'dropdown__item--active': item.id === center }"
                @mousedown.prevent="pickEntity(item)"
              >
                <span class="dropdown__item-name">{{ item.name }}</span>
                <span class="dropdown__item-id">{{ item.id }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
      <span class="hint">Search across all datasets, distributions, and data elements.</span>
    </div>

    <!-- Direction -->
    <div class="field">
      <label class="label" for="lineage-direction">Direction</label>
      <select id="lineage-direction" v-model="direction" class="select" :disabled="loading">
        <option value="UPSTREAM">&#8593; Upstream — data sources</option>
        <option value="DOWNSTREAM">&#8595; Downstream — consumers</option>
        <option value="BOTH">&#8597; Both directions</option>
      </select>
      <span class="hint">Which data-flow direction to follow.</span>
    </div>

    <!-- Depth -->
    <div class="field field--degree">
      <label class="label" for="lineage-degree">Depth</label>
      <select id="lineage-degree" v-model="degree" class="select" :disabled="loading">
        <option value="1">1 hop — direct neighbors</option>
        <option value="2">2 hops — neighbors of neighbors</option>
        <option value="3PLUS">3+ hops — extended</option>
      </select>
      <span class="hint">How many lineage steps to traverse.</span>
    </div>

    <!-- Refresh -->
    <div class="field field--action">
      <button type="button" class="btn" :disabled="loading" @click="emit('refresh')">
        Refresh
      </button>
    </div>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 0;
  row-gap: 0.65rem;
  padding: 0.65rem 0.85rem;
  background: linear-gradient(180deg, var(--dl-surface-muted, #f8fafc) 0%, var(--dl-surface-inset, #f1f5f9) 100%);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: var(--dl-radius-md, 10px);
  box-shadow: var(--dl-shadow-toolbar, 0 1px 0 #fff inset, 0 1px 2px rgba(15, 23, 42, 0.05));
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  min-width: 11rem;
  padding: 0 0.85rem;
  border-left: 1px solid var(--dl-border, #e2e8f0);
}

.field:first-child {
  border-left: none;
  padding-left: 0.35rem;
}

.field:last-child {
  padding-right: 0.35rem;
}

.field--search {
  flex: 1;
  min-width: 18rem;
}

.field--degree {
  min-width: 13rem;
}

.field--action {
  min-width: auto;
  justify-content: flex-end;
  padding-top: 1.1rem;
}

.label {
  font-size: 0.6875rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--dl-text-muted, #64748b);
}

.hint {
  font-size: 0.6rem;
  color: var(--dl-text-muted, #94a3b8);
  line-height: 1.3;
}

.select {
  min-height: 2.25rem;
  padding: 0.4rem 0.55rem;
  border-radius: var(--dl-radius-sm, 6px);
  border: 1px solid var(--dl-border-strong, #cbd5e1);
  font-size: 0.85rem;
  background: var(--dl-surface, #fff);
  color: var(--dl-heading, #0f172a);
  box-shadow: 0 1px 1px rgba(15, 23, 42, 0.04);
}

.select:focus-visible {
  outline: 2px solid var(--dl-accent, #2563eb);
  outline-offset: 1px;
}

.btn {
  min-height: 2.25rem;
  padding: 0.4rem 1rem;
  border-radius: var(--dl-radius-sm, 6px);
  border: 1px solid var(--dl-border-strong, #cbd5e1);
  background: var(--dl-surface, #fff);
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--dl-text, #334155);
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
}

.btn:hover:not(:disabled) {
  background: var(--dl-accent-soft, #eff6ff);
  border-color: rgba(37, 99, 235, 0.35);
  color: var(--dl-accent-strong, #1d4ed8);
}

.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

/* ── Search bar ──────────────────────────────────── */

.search-wrap {
  position: relative;
}

.search-input-row {
  display: flex;
  align-items: center;
  min-height: 2.25rem;
  border-radius: var(--dl-radius-sm, 6px);
  border: 1px solid var(--dl-border-strong, #cbd5e1);
  background: var(--dl-surface, #fff);
  box-shadow: 0 1px 1px rgba(15, 23, 42, 0.04);
  overflow: hidden;
}

.search-input-row:focus-within {
  border-color: var(--dl-accent, #2563eb);
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.15);
}

.search-icon {
  padding: 0 0 0 0.55rem;
  font-size: 0.8rem;
  color: #94a3b8;
  flex-shrink: 0;
}

.search-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  padding: 0.4rem 0.5rem;
  font-size: 0.85rem;
  color: var(--dl-heading, #0f172a);
}

.search-input::placeholder {
  color: #94a3b8;
}

.search-type-badge {
  flex-shrink: 0;
  padding: 0.15rem 0.45rem;
  margin-right: 0.4rem;
  border-radius: 4px;
  font-size: 0.6rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

/* ── Dropdown ──────────────────────────────────── */

.dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  z-index: 300;
  margin-top: 4px;
  max-height: 22rem;
  overflow-y: auto;
  background: #fff;
  border: 1px solid var(--dl-border-strong, #cbd5e1);
  border-radius: 8px;
  box-shadow: 0 8px 30px rgba(15, 23, 42, 0.12), 0 2px 6px rgba(15, 23, 42, 0.06);
}

.dropdown__empty {
  padding: 1rem;
  text-align: center;
  font-size: 0.8rem;
  color: #94a3b8;
}

.dropdown__loading {
  padding: 1rem;
  text-align: center;
  font-size: 0.8rem;
  color: #64748b;
  font-weight: 500;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
}

.dropdown__spinner {
  width: 14px;
  height: 14px;
  border: 2px solid #e2e8f0;
  border-top-color: #2563eb;
  border-radius: 50%;
  animation: spin 0.6s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.dropdown__loading-bar {
  height: 2px;
  background: linear-gradient(90deg, transparent, #2563eb, transparent);
  animation: loading-slide 1.2s ease-in-out infinite;
  overflow: hidden;
}

@keyframes loading-slide {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(100%); }
}

.dropdown__group {
  border-bottom: 1px solid #f1f5f9;
}

.dropdown__group:last-child {
  border-bottom: none;
}

.dropdown__group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.45rem 0.75rem 0.25rem;
  position: sticky;
  top: 0;
  background: #fafbfc;
  z-index: 1;
}

.dropdown__group-badge {
  font-size: 0.6rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  padding: 0.12rem 0.4rem;
  border-radius: 3px;
}

.dropdown__group-count {
  font-size: 0.65rem;
  color: #94a3b8;
  font-weight: 600;
}

.dropdown__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  width: 100%;
  padding: 0.45rem 0.75rem;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
  font-size: 0.8rem;
  color: var(--dl-heading, #0f172a);
  transition: background 0.08s;
}

.dropdown__item:hover {
  background: #eff6ff;
}

.dropdown__item--active {
  background: #dbeafe;
  font-weight: 600;
}

.dropdown__item-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dropdown__item-id {
  flex-shrink: 0;
  font-family: ui-monospace, monospace;
  font-size: 0.7rem;
  color: #94a3b8;
}
</style>

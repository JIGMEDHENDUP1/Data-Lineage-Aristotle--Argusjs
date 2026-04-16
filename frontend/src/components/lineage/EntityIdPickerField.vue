<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { searchEntities } from '@/services/entityApi'
import type { EntitySummaryDto, EntityType } from '@/types/entity'

const model = defineModel<string>({ default: '' })

const props = defineProps<{
  label: string
  entityType: EntityType
  disabled?: boolean
}>()

const inputId = computed(
  () =>
    `entity-pick-${props.entityType}-${props.label.toLowerCase().replace(/\s+/g, '-')}`
)

const q = ref('')
const results = ref<EntitySummaryDto[]>([])
const loading = ref(false)
const dropdownOpen = ref(false)
const inputFocused = ref(false)
let timer: ReturnType<typeof setTimeout> | null = null
let searchGen = 0

async function runSearch(query: string) {
  const gen = ++searchGen
  loading.value = true
  try {
    const res = await searchEntities({
      q: query,
      types: [props.entityType],
      limit: 40,
    })
    if (gen !== searchGen) return
    results.value = res.results
  } catch {
    if (gen === searchGen) results.value = []
  } finally {
    if (gen === searchGen) loading.value = false
  }
}

function scheduleSearch(query: string) {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void runSearch(query)
  }, 250)
}

// Look up the selected entity name for display when not focused
const selectedEntity = computed(() =>
  results.value.find((r) => r.id === model.value)
)

const displayValue = computed(() => {
  if (inputFocused.value) return q.value
  const sel = selectedEntity.value
  if (sel) return `${sel.name} (${sel.id})`
  return model.value || ''
})

const filteredResults = computed(() => {
  const needle = q.value.trim().toLowerCase()
  if (!needle) return results.value
  return results.value.filter(
    (e) =>
      e.name.toLowerCase().includes(needle) ||
      e.id.toLowerCase().includes(needle)
  )
})

function onFocus() {
  inputFocused.value = true
  q.value = ''
  dropdownOpen.value = true
  void runSearch('')
}

function onBlur() {
  setTimeout(() => {
    inputFocused.value = false
    dropdownOpen.value = false
    q.value = ''
  }, 200)
}

function onInput(ev: Event) {
  const value = (ev.target as HTMLInputElement).value
  q.value = value
  dropdownOpen.value = true
  scheduleSearch(value.trim())
}

function pickEntity(entity: EntitySummaryDto) {
  model.value = entity.id
  dropdownOpen.value = false
  inputFocused.value = false
  q.value = ''
}

function clearSelection() {
  model.value = ''
  q.value = ''
}

watch(
  () => props.entityType,
  () => { void runSearch('') }
)

// Ensure the selected entity is always in results for display
watch(
  model,
  (id) => {
    if (!id) return
    if (!results.value.some((r) => r.id === id)) {
      results.value = [
        {
          id,
          type: props.entityType,
          name: id,
          exists: true,
          owner: null,
          platform: null,
        },
        ...results.value,
      ]
    }
  },
  { immediate: true }
)

// Initial load
void runSearch('')
</script>

<template>
  <div class="field">
    <label class="label" :for="inputId">{{ label }}</label>
    <div class="picker-wrap">
      <div class="picker-input-row" :class="{ 'picker-input-row--focus': inputFocused }">
        <input
          :id="inputId"
          type="text"
          class="picker-input"
          :value="displayValue"
          :disabled="disabled"
          placeholder="Search by name or id…"
          autocomplete="off"
          @focus="onFocus"
          @blur="onBlur"
          @input="onInput"
        />
        <button
          v-if="model && !inputFocused"
          type="button"
          class="picker-clear"
          tabindex="-1"
          title="Clear selection"
          @mousedown.prevent="clearSelection"
        >×</button>
      </div>

      <div v-if="dropdownOpen" class="picker-dropdown">
        <div v-if="loading && filteredResults.length === 0" class="picker-dropdown__loading">
          Searching…
        </div>
        <div v-else-if="filteredResults.length === 0 && q.trim()" class="picker-dropdown__empty">
          No results for "{{ q }}"
        </div>
        <div v-else-if="filteredResults.length === 0 && !q.trim()" class="picker-dropdown__empty">
          No {{ entityType.toLowerCase() }}s found
        </div>
        <template v-else>
          <div v-if="loading" class="picker-dropdown__loading-bar"></div>
          <button
            v-for="r in filteredResults"
            :key="r.id"
            type="button"
            class="picker-dropdown__item"
            :class="{ 'picker-dropdown__item--active': r.id === model }"
            @mousedown.prevent="pickEntity(r)"
          >
            <span class="picker-dropdown__name">{{ r.name }}</span>
            <span class="picker-dropdown__id">{{ r.id }}</span>
          </button>
        </template>
      </div>
    </div>

    <p v-if="model && selectedEntity" class="picker-selected">
      <span class="picker-selected__name">{{ selectedEntity.name }}</span>
      <span class="picker-selected__id">{{ selectedEntity.id }}</span>
    </p>
  </div>
</template>

<style scoped>
.field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  margin-bottom: 0.65rem;
}

.label {
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #64748b;
}

.picker-wrap {
  position: relative;
}

.picker-input-row {
  display: flex;
  align-items: center;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #fff;
  overflow: hidden;
  transition: border-color 0.15s;
}

.picker-input-row--focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.15);
}

.picker-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  padding: 0.5rem 0.6rem;
  font-size: 0.88rem;
  color: #0f172a;
}

.picker-input::placeholder {
  color: #94a3b8;
}

.picker-input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.picker-clear {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.6rem;
  height: 1.6rem;
  margin-right: 0.3rem;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: #f1f5f9;
  color: #64748b;
  font-size: 1rem;
  font-weight: 600;
  cursor: pointer;
  line-height: 1;
  flex-shrink: 0;
}

.picker-clear:hover {
  background: #e2e8f0;
  color: #0f172a;
}

/* ── Dropdown ─────────────────────────────── */

.picker-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  z-index: 400;
  margin-top: 3px;
  max-height: 14rem;
  overflow-y: auto;
  background: #fff;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  box-shadow: 0 6px 20px rgba(15, 23, 42, 0.12);
}

.picker-dropdown__loading,
.picker-dropdown__empty {
  padding: 0.75rem;
  text-align: center;
  font-size: 0.78rem;
  color: #94a3b8;
}

.picker-dropdown__loading-bar {
  height: 2px;
  background: linear-gradient(90deg, transparent, #2563eb, transparent);
  animation: loading-slide 1.2s ease-in-out infinite;
}

@keyframes loading-slide {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(100%); }
}

.picker-dropdown__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  width: 100%;
  padding: 0.45rem 0.7rem;
  border: none;
  border-bottom: 1px solid #f8fafc;
  background: transparent;
  cursor: pointer;
  text-align: left;
  font-size: 0.8rem;
  color: #0f172a;
}

.picker-dropdown__item:hover {
  background: #eff6ff;
}

.picker-dropdown__item--active {
  background: #dbeafe;
  font-weight: 600;
}

.picker-dropdown__item:last-child {
  border-bottom: none;
}

.picker-dropdown__name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.picker-dropdown__id {
  flex-shrink: 0;
  font-family: ui-monospace, monospace;
  font-size: 0.68rem;
  color: #94a3b8;
}

/* ── Selected indicator ───────────────────── */

.picker-selected {
  margin: 0;
  padding: 0.25rem 0.5rem;
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  border-radius: 4px;
  font-size: 0.75rem;
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.picker-selected__name {
  font-weight: 600;
  color: #047857;
}

.picker-selected__id {
  font-family: ui-monospace, monospace;
  font-size: 0.68rem;
  color: #64748b;
}
</style>

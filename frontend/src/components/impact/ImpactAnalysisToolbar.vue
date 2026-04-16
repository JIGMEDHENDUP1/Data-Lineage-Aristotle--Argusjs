<script setup lang="ts">
import { computed } from 'vue'
import type { EntitySummaryDto } from '@/types/entity'
import type { ImpactDirection } from '@/types/lineage'
import type { LineageDegreeParam } from '@/services/lineageApi'

const center = defineModel<string>('center', { required: true })
const direction = defineModel<ImpactDirection>('direction', { required: true })
const degree = defineModel<LineageDegreeParam>('degree', { required: true })
const filterQuery = defineModel<string>('filterQuery', { required: true })

defineProps<{
  centerOptions: EntitySummaryDto[]
  loading?: boolean
}>()

const emit = defineEmits<{
  refresh: []
}>()

const upstreamActive = computed(() => direction.value === 'UPSTREAM')
const downstreamActive = computed(() => direction.value === 'DOWNSTREAM')

function setDirection(next: ImpactDirection) {
  direction.value = next
}
</script>

<template>
  <div class="toolbar" role="region" aria-label="Impact analysis filters">
    <div class="field">
      <label class="label" for="impact-center">Center dataset</label>
      <select
        id="impact-center"
        v-model="center"
        class="select"
        :disabled="loading"
      >
        <option v-for="opt in centerOptions" :key="opt.id" :value="opt.id">
          {{ opt.name }} ({{ opt.id }})
        </option>
      </select>
    </div>

    <div class="field field--direction">
      <span class="label" id="impact-direction-label">Direction</span>
      <div
        class="toggle"
        role="group"
        aria-labelledby="impact-direction-label"
      >
        <button
          type="button"
          class="toggle__btn"
          :class="{ 'toggle__btn--active': upstreamActive }"
          :disabled="loading"
          :aria-pressed="upstreamActive"
          @click="setDirection('UPSTREAM')"
        >
          Upstream
        </button>
        <button
          type="button"
          class="toggle__btn"
          :class="{ 'toggle__btn--active': downstreamActive }"
          :disabled="loading"
          :aria-pressed="downstreamActive"
          @click="setDirection('DOWNSTREAM')"
        >
          Downstream
        </button>
      </div>
    </div>

    <div class="field">
      <label class="label" for="impact-degree">Degree (hops)</label>
      <select id="impact-degree" v-model="degree" class="select" :disabled="loading">
        <option value="1">1</option>
        <option value="2">2</option>
        <option value="3PLUS">3+</option>
      </select>
    </div>

    <div class="field field--grow">
      <label class="label" for="impact-filter">Filter results</label>
      <input
        id="impact-filter"
        v-model="filterQuery"
        type="search"
        class="input"
        placeholder="Search by id, name, or path…"
        :disabled="loading"
        autocomplete="off"
      />
    </div>

    <div class="field field--action">
      <span class="label" aria-hidden="true">&nbsp;</span>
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
  align-items: flex-end;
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
  min-width: 12rem;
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

.field--direction {
  min-width: 14rem;
}

.field--grow {
  flex: 1 1 14rem;
  min-width: 10rem;
}

.field--action {
  min-width: auto;
}

.label {
  font-size: 0.6875rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--dl-text-muted, #64748b);
}

.select,
.input {
  min-height: 2.25rem;
  padding: 0.4rem 0.55rem;
  border-radius: var(--dl-radius-sm, 6px);
  border: 1px solid var(--dl-border-strong, #cbd5e1);
  font-size: 0.875rem;
  background: var(--dl-surface, #fff);
  color: var(--dl-heading, #0f172a);
  box-shadow: 0 1px 1px rgba(15, 23, 42, 0.04);
  box-sizing: border-box;
}

.input::placeholder {
  color: #94a3b8;
}

.select:focus-visible,
.input:focus-visible {
  outline: 2px solid var(--dl-accent, #2563eb);
  outline-offset: 1px;
}

.toggle {
  display: inline-flex;
  min-height: 2.25rem;
  border-radius: var(--dl-radius-sm, 6px);
  border: 1px solid var(--dl-border-strong, #cbd5e1);
  overflow: hidden;
  background: var(--dl-surface, #fff);
  box-shadow: 0 1px 1px rgba(15, 23, 42, 0.04);
}

.toggle__btn {
  padding: 0.4rem 0.85rem;
  border: none;
  background: transparent;
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  color: var(--dl-text-muted, #64748b);
}

.toggle__btn + .toggle__btn {
  border-left: 1px solid var(--dl-border, #e2e8f0);
}

.toggle__btn:hover:not(:disabled) {
  background: var(--dl-surface-muted, #f8fafc);
  color: var(--dl-heading, #0f172a);
}

.toggle__btn--active {
  background: var(--dl-accent-soft, #eff6ff);
  color: var(--dl-accent-strong, #1d4ed8);
  font-weight: 600;
}

.toggle__btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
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
</style>

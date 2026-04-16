<script setup lang="ts">
import type { ColumnDetailEntry } from '@/types/columnLineageDetail'

defineProps<{
  column: ColumnDetailEntry
  columnNodeId: string
  /** Local highlight (when user clicks the chip). */
  selected?: boolean
  /** True when this column has column-level lineage edges coming into it. */
  hasUpstream?: boolean
  /** True when the upstream edge(s) are inferred (fuzzy / positional), not explicit. */
  upstreamIsInferred?: boolean
}>()

defineEmits<{
  select: [columnNodeId: string]
}>()
</script>

<template>
  <button
    type="button"
    class="chip"
    :class="{
      'chip--selected': selected,
      'chip--explicit': hasUpstream && !upstreamIsInferred,
      'chip--inferred': hasUpstream && upstreamIsInferred,
    }"
    :title="column.dataElementName
      ? `${column.path} · ${column.dataElementName}`
      : column.path"
    @click.stop="$emit('select', columnNodeId)"
  >
    <span class="chip__bullet" aria-hidden="true"></span>
    <span class="chip__body">
      <span class="chip__name">{{ column.path }}</span>
      <span v-if="column.dataElementName" class="chip__element">
        {{ column.dataElementName }}
      </span>
    </span>
    <span v-if="column.type" class="chip__type">{{ column.type }}</span>
    <span
      v-if="hasUpstream"
      class="chip__badge"
      :class="{ 'chip__badge--inferred': upstreamIsInferred }"
      :title="upstreamIsInferred ? 'Inferred upstream lineage' : 'Explicit upstream lineage'"
      :aria-label="upstreamIsInferred ? 'Inferred upstream' : 'Explicit upstream'"
    >{{ upstreamIsInferred ? '≈' : '↑' }}</span>
  </button>
</template>

<style scoped>
.chip {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  width: 100%;
  padding: 0.3rem 0.5rem 0.3rem 0.45rem;
  background: #fff;
  border: 1px solid #ede9fe;
  border-left: 3px solid #c4b5fd;
  border-radius: 6px;
  font-family: inherit;
  font-size: 0.7rem;
  color: #334155;
  text-align: left;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease, background 0.15s ease;
  box-shadow: 0 1px 1px rgba(139, 92, 246, 0.04);
  user-select: none;
}

.chip:hover {
  border-color: #a78bfa;
  border-left-color: #8b5cf6;
  box-shadow: 0 2px 6px rgba(139, 92, 246, 0.14);
  transform: translateX(1px);
}

.chip:focus-visible {
  outline: none;
  border-color: #8b5cf6;
  box-shadow: 0 0 0 2px rgba(139, 92, 246, 0.25);
}

.chip--selected {
  background: #f5f3ff;
  border-color: #8b5cf6;
  border-left-color: #7c3aed;
  box-shadow: 0 0 0 2px rgba(139, 92, 246, 0.22);
}

.chip--explicit .chip__bullet { background: #8b5cf6; }
.chip--inferred .chip__bullet { background: #f59e0b; }

.chip__bullet {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #c4b5fd;
  flex-shrink: 0;
}

.chip__body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  gap: 0.08rem;
}

.chip__name {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.7rem;
  font-weight: 600;
  color: #1e1b4b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.25;
}

.chip__element {
  font-size: 0.6rem;
  color: #7c3aed;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.25;
}

.chip__type {
  font-size: 0.58rem;
  font-weight: 700;
  color: #64748b;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 0.1rem 0.3rem;
  border-radius: 3px;
  background: #f1f5f9;
  flex-shrink: 0;
  line-height: 1;
}

.chip__badge {
  font-size: 0.68rem;
  font-weight: 700;
  line-height: 1;
  width: 1rem;
  height: 1rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  flex-shrink: 0;
  background: #ddd6fe;
  color: #5b21b6;
}

.chip__badge--inferred {
  background: #fef3c7;
  color: #92400e;
}
</style>

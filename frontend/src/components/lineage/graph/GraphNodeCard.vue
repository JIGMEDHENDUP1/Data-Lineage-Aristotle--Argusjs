<script setup lang="ts">
import type { GraphRenderNode } from '@/types/graphRenderModel'

defineProps<{
  node: GraphRenderNode
  selected: boolean
  /**
   * When `childCount` is > 0 the button renders a count badge. Set this for
   * DATASET→distribution expansion, or for a DISTRIBUTION once its column
   * count has been loaded.
   */
  childCount?: number | null
  /** Current expand/collapse state (controls chevron rotation). */
  expanded?: boolean
  /**
   * Force the expand button to render even when `childCount` is 0 / null.
   * Used for DISTRIBUTION nodes whose column count isn't known until the
   * user clicks to expand and we fetch on demand.
   */
  expandable?: boolean
  /** Show a subtle loading indicator inside the expand button. */
  expandLoading?: boolean
  /**
   * Semantic hint for the expand affordance. `'columns'` renders a different
   * accent so the user understands they are drilling into field-level detail
   * rather than child distributions.
   */
  expandKind?: 'children' | 'columns'
}>()

defineEmits<{
  select: [nodeId: string]
  'toggle-expand': []
}>()

const KIND_ICONS: Record<string, string> = {
  DATASET: '◆',
  DISTRIBUTION: '◈',
  DATAELEMENT: '◉',
  FIELD: '▣',
  COLUMN: '▣',
}

const KIND_LABELS: Record<string, string> = {
  DATASET: 'Dataset',
  DISTRIBUTION: 'Distribution',
  DATAELEMENT: 'Data Element',
  FIELD: 'Field',
  COLUMN: 'Column',
}
</script>

<template>
  <button
    type="button"
    class="node"
    :class="[
      `node--${node.entityKind.toLowerCase()}`,
      {
        'node--selected': selected,
        'node--center': node.isCenter,
        'node--ghost': !node.exists,
      },
    ]"
    :title="`${KIND_LABELS[node.entityKind] ?? node.entityKind} · ${node.id}`"
    @click="$emit('select', node.id)"
  >
    <!-- Entity icon badge -->
    <div class="node__icon">
      <span class="node__icon-glyph">{{ KIND_ICONS[node.entityKind] ?? '◆' }}</span>
    </div>

    <!-- Content -->
    <div class="node__content">
      <p class="node__name">{{ node.label }}</p>
      <p v-if="node.subLabel" class="node__sub">{{ node.subLabel }}</p>
      <div class="node__meta">
        <span class="node__kind">{{ KIND_LABELS[node.entityKind] ?? node.entityKind }}</span>
        <span v-if="node.isCenter" class="node__center-badge">center</span>
        <span v-if="!node.exists" class="node__ghost-badge">unresolved</span>
      </div>
    </div>

    <!--
      Expand toggle.
      Renders when there are known children (`childCount > 0`) OR when the
      parent explicitly marks this node as expandable (distributions whose
      column counts aren't known upfront).
    -->
    <div
      v-if="(childCount ?? 0) > 0 || expandable"
      class="node__expand"
      :class="{
        'node__expand--columns': expandKind === 'columns',
        'node__expand--open': expanded,
      }"
      role="button"
      tabindex="-1"
      :title="expandKind === 'columns'
        ? (expanded ? 'Hide columns' : 'Show columns')
        : (expanded ? 'Hide children' : 'Show children')"
      @click.stop="$emit('toggle-expand')"
    >
      <span
        v-if="expandLoading"
        class="node__expand-spinner"
        aria-hidden="true"
      ></span>
      <span
        v-else-if="(childCount ?? 0) > 0"
        class="node__expand-count"
      >{{ childCount }}</span>
      <span
        v-else-if="expandKind === 'columns'"
        class="node__expand-hint"
      >cols</span>

      <svg
        class="node__expand-chevron"
        :class="{ 'node__expand-chevron--open': expanded }"
        viewBox="0 0 12 12"
        width="12"
        height="12"
        aria-hidden="true"
      >
        <path
          d="M3 4.5 L6 7.5 L9 4.5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </div>
  </button>
</template>

<style scoped>
.node {
  display: flex;
  align-items: stretch;
  width: 100%;
  text-align: left;
  cursor: pointer;
  padding: 0;
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  transition: box-shadow 0.18s ease, border-color 0.18s ease, transform 0.18s ease;
  overflow: hidden;
  min-height: 2.85rem;
  gap: 0;
}

.node:hover {
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
  transform: translateY(-1px);
  border-color: var(--dl-border-strong, #cbd5e1);
}

/* ── Entity kind color themes ───────────────────── */

.node--dataset { --node-accent: #3b82f6; --node-bg: #eff6ff; --node-icon-bg: #dbeafe; }
.node--distribution { --node-accent: #8b5cf6; --node-bg: #f5f3ff; --node-icon-bg: #ede9fe; }
.node--dataelement { --node-accent: #10b981; --node-bg: #ecfdf5; --node-icon-bg: #d1fae5; }
.node--field { --node-accent: #f59e0b; --node-bg: #fffbeb; --node-icon-bg: #fef3c7; }
.node--column { --node-accent: #f59e0b; --node-bg: #fffbeb; --node-icon-bg: #fef3c7; }

/* ── Selected state ─────────────────────────────── */

.node--selected {
  border-color: var(--node-accent, #3b82f6);
  background: var(--node-bg, #eff6ff);
  box-shadow:
    0 0 0 3px color-mix(in srgb, var(--node-accent, #3b82f6) 18%, transparent),
    0 2px 8px rgba(15, 23, 42, 0.08);
  transform: translateY(-1px);
}

/* ── Center node ────────────────────────────────── */

.node--center:not(.node--selected) {
  border-color: color-mix(in srgb, var(--node-accent, #3b82f6) 50%, #e2e8f0);
  background: color-mix(in srgb, var(--node-bg, #eff6ff) 40%, #fff);
}

/* ── Ghost node ─────────────────────────────────── */

.node--ghost {
  border-style: dashed;
  opacity: 0.65;
  background: #fafafa;
}

.node--ghost .node__name { font-style: italic; }

/* ── Icon badge ─────────────────────────────────── */

.node__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 2.4rem;
  min-width: 2.4rem;
  background: var(--node-icon-bg, #f1f5f9);
  border-right: 1px solid color-mix(in srgb, var(--node-accent, #cbd5e1) 20%, #e2e8f0);
  transition: background 0.15s;
}

.node--selected .node__icon {
  background: color-mix(in srgb, var(--node-accent, #3b82f6) 15%, #fff);
}

.node__icon-glyph {
  font-size: 1rem;
  color: var(--node-accent, #64748b);
  line-height: 1;
}

/* ── Content ────────────────────────────────────── */

.node__content {
  flex: 1;
  min-width: 0;
  padding: 0.55rem 0.75rem;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0.15rem;
}

.node__name {
  margin: 0;
  font-size: 0.8125rem;
  font-weight: 600;
  color: #0f172a;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.node__sub {
  margin: 0;
  font-size: 0.7rem;
  color: #64748b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.node__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem;
  margin-top: 0.2rem;
}

.node__kind {
  font-size: 0.5625rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  padding: 0.1rem 0.35rem;
  border-radius: 4px;
  background: var(--node-icon-bg, #f1f5f9);
  color: var(--node-accent, #475569);
}

.node__center-badge {
  font-size: 0.5625rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  padding: 0.1rem 0.35rem;
  border-radius: 4px;
  background: #dbeafe;
  color: #1d4ed8;
}

.node__ghost-badge {
  font-size: 0.5625rem;
  font-weight: 600;
  padding: 0.1rem 0.35rem;
  border-radius: 4px;
  background: #fef2f2;
  color: #b91c1c;
}

/* ── Expand toggle ──────────────────────────────── */

.node__expand {
  display: flex;
  align-items: center;
  gap: 0.22rem;
  padding: 0 0.55rem;
  border-left: 1px solid var(--dl-border, #e2e8f0);
  cursor: pointer;
  user-select: none;
  transition: background 0.12s, color 0.12s;
  background: var(--dl-surface-inset, #f8fafc);
  color: var(--node-accent, #6366f1);
}

.node__expand:hover {
  background: var(--node-icon-bg, #f1f5f9);
}

.node__expand--columns {
  background: linear-gradient(180deg, #f5f3ff 0%, #ede9fe 100%);
  border-left-color: #ddd6fe;
}

.node__expand--columns:hover {
  background: linear-gradient(180deg, #ede9fe 0%, #ddd6fe 100%);
}

.node__expand--open {
  background: color-mix(in srgb, var(--node-accent, #6366f1) 14%, #fff);
}

.node__expand--columns.node__expand--open {
  background: linear-gradient(180deg, #ddd6fe 0%, #c4b5fd 100%);
  color: #4c1d95;
}

.node__expand-count {
  font-size: 0.6875rem;
  font-weight: 700;
  color: currentColor;
  line-height: 1;
}

.node__expand-hint {
  font-size: 0.58rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: currentColor;
  line-height: 1;
  opacity: 0.75;
}

.node__expand-chevron {
  color: currentColor;
  transition: transform 0.22s ease;
}

.node__expand-chevron--open {
  transform: rotate(180deg);
}

.node__expand-spinner {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 1.5px solid currentColor;
  border-right-color: transparent;
  animation: node-spin 0.8s linear infinite;
  opacity: 0.7;
}

@keyframes node-spin {
  to { transform: rotate(360deg); }
}
</style>

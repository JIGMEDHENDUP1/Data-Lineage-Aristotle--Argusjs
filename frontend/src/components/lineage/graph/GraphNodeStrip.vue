<script setup lang="ts">
import type { GraphRenderNode } from '@/types/graphRenderModel'

defineProps<{
  nodes: GraphRenderNode[]
  selectedId: string | null
}>()

const emit = defineEmits<{
  select: [nodeId: string]
}>()

function kindClass(kind: GraphRenderNode['entityKind']) {
  return `node-chip--kind-${kind.toLowerCase()}`
}
</script>

<template>
  <section class="section">
    <h3 class="section__title">Nodes ({{ nodes.length }})</h3>
    <p class="hint">Center is marked. Click a node to inspect details.</p>
    <div class="nodes" role="list">
      <button
        v-for="n in nodes"
        :key="n.id"
        type="button"
        class="node-chip"
        :class="[
          kindClass(n.entityKind),
          {
            'node-chip--selected': n.id === selectedId,
            'node-chip--center': n.isCenter,
            'node-chip--ghost': !n.exists,
          },
        ]"
        role="listitem"
        @click="emit('select', n.id)"
      >
        <span class="node-chip__kind" aria-hidden="true">{{ n.entityKind[0] }}</span>
        <span class="node-chip__name">{{ n.label }}</span>
        <span v-if="n.isCenter" class="node-chip__badge" title="Graph center">center</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.section__title {
  margin: 0 0 0.35rem;
  font-size: 0.8125rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--dl-text-muted, #64748b);
}

.hint {
  margin: 0 0 0.65rem;
  font-size: 0.78rem;
  color: var(--dl-text-muted, #64748b);
  line-height: 1.4;
}

.nodes {
  display: flex;
  flex-wrap: wrap;
  gap: 0.55rem;
}

.node-chip {
  display: inline-flex;
  align-items: stretch;
  gap: 0;
  padding: 0;
  border-radius: var(--dl-radius-sm, 6px);
  border: 1px solid var(--dl-border-strong, #cbd5e1);
  background: var(--dl-surface, #fff);
  font-size: 0.8125rem;
  cursor: pointer;
  text-align: left;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
  overflow: hidden;
  min-height: 2.35rem;
}

.node-chip:hover {
  border-color: #94a3b8;
  background: var(--dl-surface-muted, #f8fafc);
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.07);
}

.node-chip--selected {
  border-color: var(--dl-accent, #2563eb);
  background: var(--dl-accent-soft, #eff6ff);
  box-shadow:
    0 0 0 1px var(--dl-accent, #2563eb),
    0 2px 8px rgba(37, 99, 235, 0.12);
}

.node-chip--center:not(.node-chip--selected) {
  border-style: dashed;
}

.node-chip--ghost {
  opacity: 0.8;
  border-color: #fca5a5;
}

.node-chip__name {
  font-weight: 600;
  color: var(--dl-heading, #0f172a);
  padding: 0.45rem 0.65rem 0.45rem 0.5rem;
  display: inline-flex;
  align-items: center;
  border-left: 3px solid var(--dl-border-strong, #cbd5e1);
}

.node-chip--kind-dataset .node-chip__name {
  border-left-color: #3b82f6;
}

.node-chip--kind-distribution .node-chip__name {
  border-left-color: #6366f1;
}

.node-chip--kind-column .node-chip__name {
  border-left-color: #10b981;
}

.node-chip__kind {
  font-size: 0.625rem;
  font-weight: 800;
  width: 1.65rem;
  min-width: 1.65rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-right: 1px solid var(--dl-border, #e2e8f0);
  background: var(--dl-surface-inset, #f1f5f9);
  color: var(--dl-text-muted, #64748b);
  align-self: stretch;
}

.node-chip--kind-distribution .node-chip__kind {
  background: #e0e7ff;
  color: #4338ca;
}

.node-chip--kind-column .node-chip__kind {
  background: #d1fae5;
  color: #047857;
}

.node-chip__badge {
  font-size: 0.5625rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--dl-accent-strong, #1d4ed8);
  background: #dbeafe;
  padding: 0.15rem 0.4rem;
  border-radius: 3px;
  margin-right: 0.45rem;
  align-self: center;
}
</style>

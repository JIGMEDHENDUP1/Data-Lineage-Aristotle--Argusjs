<script setup lang="ts">
import { formatAuditSummaryLine, formatConfidencePercent01 } from '@/lib/lineageEvidenceAuditUi'
import { defaultEdgeMetaBadges } from '@/lib/lineageGraphEdgeMeta'
import type { EdgeMetaResolver, GraphEdgeMetaVariant, GraphRenderEdge } from '@/types/graphRenderModel'

const props = defineProps<{
  edges: GraphRenderEdge[]
  labelFor: (nodeId: string) => string
  /** If omitted, `defaultEdgeMetaBadges` is used. */
  resolveEdgeMeta?: EdgeMetaResolver
}>()

function metaFor(edge: GraphRenderEdge) {
  const fn = props.resolveEdgeMeta ?? defaultEdgeMetaBadges
  return fn(edge)
}

function pillClass(variant?: GraphEdgeMetaVariant) {
  if (variant === 'muted') return 'pill pill--muted'
  if (variant === 'accent') return 'pill pill--accent'
  return 'pill'
}

function edgeAuditLine(e: GraphRenderEdge): string {
  return formatAuditSummaryLine(e.lastUpdated, e.updatedBy)
}
</script>

<template>
  <section class="section">
    <h3 class="section__title">Edges ({{ edges.length }})</h3>
    <ul class="edges" aria-label="Lineage edges">
      <li
        v-for="e in edges"
        :key="e.id"
        class="edge-row"
        :class="`edge-row--kind-${e.entityKind.toLowerCase()}`"
      >
        <div class="edge-row__main">
          <span class="edge-row__ids">
            <span class="mono">{{ labelFor(e.fromId) }}</span>
            <span class="edge-row__arrow" aria-hidden="true">→</span>
            <span class="mono">{{ labelFor(e.toId) }}</span>
          </span>
          <span class="edge-row__meta">
            <span
              v-for="b in metaFor(e)"
              :key="`${e.id}-${b.key}`"
              :class="pillClass(b.variant)"
            >
              {{ b.text }}
            </span>
          </span>
        </div>
        <p class="edge-row__sub">
          <span>Confidence {{ formatConfidencePercent01(e.confidence) }}</span>
          <template v-if="edgeAuditLine(e)">
            <span class="edge-row__sep" aria-hidden="true">·</span>
            <span class="edge-row__audit">{{ edgeAuditLine(e) }}</span>
          </template>
        </p>
      </li>
    </ul>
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

.edges {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.edge-row {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  padding: 0.55rem 0.7rem;
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: var(--dl-radius-sm, 6px);
  background: var(--dl-surface, #fff);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}

.edge-row__main {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}

.edge-row--kind-distribution {
  border-left: 3px solid #6366f1;
}

.edge-row--kind-column {
  border-left: 3px solid #10b981;
}

.edge-row__ids {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  flex-wrap: wrap;
}

.edge-row__arrow {
  color: #94a3b8;
  font-weight: 600;
}

.edge-row__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}

.edge-row__sub {
  margin: 0;
  font-size: 0.72rem;
  color: #64748b;
  line-height: 1.35;
}

.edge-row__sep {
  margin: 0 0.2rem;
  color: #cbd5e1;
}

.edge-row__audit {
  font-family: ui-monospace, monospace;
  font-size: 0.68rem;
}

.mono {
  font-family: ui-monospace, monospace;
  font-size: 0.8rem;
  color: #334155;
}

.pill {
  font-size: 0.7rem;
  font-weight: 600;
  padding: 0.15rem 0.4rem;
  border-radius: 4px;
  background: #e0e7ff;
  color: #3730a3;
}

.pill--muted {
  background: #f1f5f9;
  color: #475569;
  font-weight: 500;
}

.pill--accent {
  background: #fef3c7;
  color: #92400e;
}
</style>

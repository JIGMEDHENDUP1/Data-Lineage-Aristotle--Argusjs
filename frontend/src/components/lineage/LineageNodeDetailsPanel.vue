<script setup lang="ts">
import {
  formatConfidencePercent01,
  formatIsoDateTimeShort,
  formatUpdatedBy,
} from '@/lib/lineageEvidenceAuditUi'
import type { LineageGraphEntityKind } from '@/types/graphRenderModel'
import type {
  LineageNodeDetailsModel,
  NeighborKindGroup,
} from '@/types/lineageNodeDetails'

defineProps<{
  /** Built by `buildLineageNodeDetailsModel` — null when nothing is selected. */
  model: LineageNodeDetailsModel | null
}>()

/**
 * Strip HTML tags from a string for safe display.
 * Aristotle API returns definitions wrapped in <p> tags.
 */
function stripHtml(html: string | null | undefined): string {
  if (!html) return ''
  return html.replace(/<[^>]*>/g, '').trim()
}

function formatEvidenceLine(m: LineageNodeDetailsModel): string {
  const q = m.edgeQuality
  if (!q || q.evidenceCounts.length === 0) return ''
  return q.evidenceCounts.map((x) => `${x.evidenceType} ×${x.count}`).join(' · ')
}

function formatConfidenceRangePct(q: LineageNodeDetailsModel['edgeQuality']): string | null {
  if (!q || (q.confidenceMin == null && q.confidenceMax == null)) return null
  if (q.confidenceMin != null && q.confidenceMax != null) {
    if (q.confidenceMin === q.confidenceMax) return formatConfidencePercent01(q.confidenceMin)
    return `${formatConfidencePercent01(q.confidenceMin)}–${formatConfidencePercent01(q.confidenceMax)}`
  }
  return formatConfidencePercent01(q.confidenceMin ?? q.confidenceMax)
}

// ── Entity kind labels (singular / plural) ──────────────────────────

const KIND_SINGULAR: Record<LineageGraphEntityKind, string> = {
  DATASET: 'dataset',
  DISTRIBUTION: 'distribution',
  DATAELEMENT: 'data element',
  FIELD: 'field',
  COLUMN: 'column',
}

const KIND_PLURAL: Record<LineageGraphEntityKind, string> = {
  DATASET: 'datasets',
  DISTRIBUTION: 'distributions',
  DATAELEMENT: 'data elements',
  FIELD: 'fields',
  COLUMN: 'columns',
}

function kindLabel(kind: LineageGraphEntityKind, count: number): string {
  return count === 1 ? KIND_SINGULAR[kind] : KIND_PLURAL[kind]
}

type Flavour = 'upstream' | 'downstream' | 'parent' | 'child'

/**
 * Render a row label like "Upstream datasets" or "Parent dataset".
 * Capitalises the flavour and uses the correct singular/plural form.
 */
function groupTitle(flavour: Flavour, group: NeighborKindGroup): string {
  const prefix = {
    upstream: 'Upstream',
    downstream: 'Downstream',
    parent: 'Parent',
    child: 'Child',
  }[flavour]
  return `${prefix} ${kindLabel(group.entityKind, group.count)}`
}

// ── Section visibility helpers ──────────────────────────────────────

function hasAnyGroup(groups: NeighborKindGroup[] | undefined): boolean {
  return !!groups && groups.length > 0
}

function anySameLevel(m: LineageNodeDetailsModel): boolean {
  const r = m.relationships
  if (!r) return false
  return hasAnyGroup(r.sameLevelUpstream) || hasAnyGroup(r.sameLevelDownstream)
}

function anyStructural(m: LineageNodeDetailsModel): boolean {
  const r = m.relationships
  if (!r) return false
  return hasAnyGroup(r.parents) || hasAnyGroup(r.children)
}

function anyCrossLevel(m: LineageNodeDetailsModel): boolean {
  const r = m.relationships
  if (!r) return false
  return hasAnyGroup(r.crossLevelUpstream) || hasAnyGroup(r.crossLevelDownstream)
}

function anyRelationships(m: LineageNodeDetailsModel): boolean {
  return anySameLevel(m) || anyStructural(m) || anyCrossLevel(m)
}
</script>

<template>
  <aside class="panel" aria-label="Selected node details">
    <div v-if="!model" class="empty">
      <p>Click a node in the graph to see its details.</p>
    </div>

    <template v-else>
      <!-- ── Selected node identity ────────────────────────── -->
      <header class="head">
        <div class="head__row">
          <span class="head__label">{{ model.node.label }}</span>
          <span class="pill" :class="`pill--${model.node.entityKind.toLowerCase()}`">{{
            model.node.entityKind
          }}</span>
          <span v-if="model.node.isCenter" class="chip chip--center">Center</span>
        </div>
        <p class="head__id">
          <span class="head__id-key">ID</span>
          <code class="head__id-val">{{ model.node.id }}</code>
        </p>
        <p v-if="model.node.subLabel" class="sub">
          <span class="sub__k">Field</span> <span class="mono">{{ model.node.subLabel }}</span>
        </p>
      </header>

      <!-- ── Registry metadata ──────────────────────────────── -->
      <section class="block" aria-label="Registry">
        <h4 class="block__title">Registry</h4>
        <dl class="dl">
          <div class="row">
            <dt>Exists</dt>
            <dd>
              <span :class="model.node.exists ? 'ok' : 'bad'">{{
                model.node.exists ? 'Yes' : 'No (placeholder)'
              }}</span>
            </dd>
          </div>
          <div v-if="model.node.owner != null && model.node.owner !== ''" class="row">
            <dt>Owner</dt>
            <dd>{{ model.node.owner }}</dd>
          </div>
          <div v-if="model.node.platform != null && model.node.platform !== ''" class="row">
            <dt>Platform</dt>
            <dd>{{ model.node.platform }}</dd>
          </div>
        </dl>
      </section>

      <section
        v-if="
          model.node.entityKind === 'DATASET' ||
          model.node.entityKind === 'DISTRIBUTION' ||
          model.node.entityKind === 'DATAELEMENT' ||
          model.node.entityKind === 'FIELD' ||
          model.enrichment.loading ||
          model.enrichment.error
        "
        class="block"
        aria-label="Extended metadata"
      >
        <h4 class="block__title">Metadata</h4>
        <p v-if="model.enrichment.loading" class="block__meta">Loading registry details…</p>
        <p v-else-if="model.enrichment.error" class="block__warn">{{ model.enrichment.error }}</p>
        <template v-else>
          <p v-if="model.enrichment.description" class="desc">{{ stripHtml(model.enrichment.description) }}</p>
          <p v-else-if="model.node.exists" class="block__meta muted">No description in registry.</p>
          <p
            v-if="model.node.entityKind === 'DISTRIBUTION' && model.enrichment.fieldCount != null"
            class="block__text"
          >
            Columns: {{ model.enrichment.fieldCount }}
          </p>
        </template>
      </section>

      <!-- ══════════════════════════════════════════════════════
           RELATIONSHIPS (the redesigned section)

           Three clearly separated groups:
             A. Lineage · same metadata level (peer data flow)
             B. Structure · containment hierarchy (parent/child)
             C. Lineage · cross-level (rare, only if present)
           ══════════════════════════════════════════════════════ -->
      <section
        v-if="model.relationships"
        class="rels"
        aria-label="Relationships for the selected node"
      >
        <h4 class="rels__title">Relationships</h4>

        <p v-if="!anyRelationships(model)" class="rels__empty">
          No lineage or structural relationships found in the currently loaded graph.
          <span v-if="model.incidentEdgeCount > 0">
            ({{ model.incidentEdgeCount }} incident edge{{ model.incidentEdgeCount === 1 ? '' : 's' }})
          </span>
        </p>

        <!-- A. SAME-LEVEL LINEAGE ──────────────────────────── -->
        <div v-if="anySameLevel(model)" class="rel-group rel-group--lineage">
          <div class="rel-group__head">
            <span class="rel-group__swatch" aria-hidden="true"></span>
            <div>
              <h5 class="rel-group__title">Lineage · same metadata level</h5>
              <p class="rel-group__hint">Peer data flow at this entity's metadata layer.</p>
            </div>
          </div>

          <div
            v-for="group in model.relationships.sameLevelUpstream"
            :key="`u-${group.entityKind}`"
            class="rel-row"
          >
            <div class="rel-row__head">
              <span class="rel-dir rel-dir--up" aria-hidden="true">←</span>
              <span class="rel-row__label">{{ groupTitle('upstream', group) }}</span>
              <span class="rel-row__count">{{ group.count }}</span>
            </div>
            <ul class="rel-items">
              <li v-for="item in group.items" :key="item.id" class="rel-items__item">
                {{ item.label }}
              </li>
              <li v-if="group.moreCount > 0" class="rel-items__more">
                +{{ group.moreCount }} more
              </li>
            </ul>
          </div>

          <div
            v-for="group in model.relationships.sameLevelDownstream"
            :key="`d-${group.entityKind}`"
            class="rel-row"
          >
            <div class="rel-row__head">
              <span class="rel-dir rel-dir--down" aria-hidden="true">→</span>
              <span class="rel-row__label">{{ groupTitle('downstream', group) }}</span>
              <span class="rel-row__count">{{ group.count }}</span>
            </div>
            <ul class="rel-items">
              <li v-for="item in group.items" :key="item.id" class="rel-items__item">
                {{ item.label }}
              </li>
              <li v-if="group.moreCount > 0" class="rel-items__more">
                +{{ group.moreCount }} more
              </li>
            </ul>
          </div>
        </div>

        <!-- B. STRUCTURE ───────────────────────────────────── -->
        <div v-if="anyStructural(model)" class="rel-group rel-group--structure">
          <div class="rel-group__head">
            <span class="rel-group__swatch" aria-hidden="true"></span>
            <div>
              <h5 class="rel-group__title">Structure · containment hierarchy</h5>
              <p class="rel-group__hint">Parent / child relationships (not data flow).</p>
            </div>
          </div>

          <div
            v-for="group in model.relationships.parents"
            :key="`p-${group.entityKind}`"
            class="rel-row"
          >
            <div class="rel-row__head">
              <span class="rel-dir rel-dir--parent" aria-hidden="true">↑</span>
              <span class="rel-row__label">{{ groupTitle('parent', group) }}</span>
              <span class="rel-row__count">{{ group.count }}</span>
            </div>
            <ul class="rel-items">
              <li v-for="item in group.items" :key="item.id" class="rel-items__item">
                {{ item.label }}
              </li>
              <li v-if="group.moreCount > 0" class="rel-items__more">
                +{{ group.moreCount }} more
              </li>
            </ul>
          </div>

          <div
            v-for="group in model.relationships.children"
            :key="`c-${group.entityKind}`"
            class="rel-row"
          >
            <div class="rel-row__head">
              <span class="rel-dir rel-dir--child" aria-hidden="true">↓</span>
              <span class="rel-row__label">{{ groupTitle('child', group) }}</span>
              <span class="rel-row__count">{{ group.count }}</span>
            </div>
            <ul class="rel-items">
              <li v-for="item in group.items" :key="item.id" class="rel-items__item">
                {{ item.label }}
              </li>
              <li v-if="group.moreCount > 0" class="rel-items__more">
                +{{ group.moreCount }} more
              </li>
            </ul>
          </div>
        </div>

        <!-- C. CROSS-LEVEL LINEAGE ─────────────────────────── -->
        <div v-if="anyCrossLevel(model)" class="rel-group rel-group--cross">
          <div class="rel-group__head">
            <span class="rel-group__swatch" aria-hidden="true"></span>
            <div>
              <h5 class="rel-group__title">Lineage · cross metadata level</h5>
              <p class="rel-group__hint">
                Rare lineage edges that span different metadata layers.
              </p>
            </div>
          </div>

          <div
            v-for="group in model.relationships.crossLevelUpstream"
            :key="`cu-${group.entityKind}`"
            class="rel-row"
          >
            <div class="rel-row__head">
              <span class="rel-dir rel-dir--up" aria-hidden="true">←</span>
              <span class="rel-row__label">
                {{ groupTitle('upstream', group) }} (cross-layer)
              </span>
              <span class="rel-row__count">{{ group.count }}</span>
            </div>
            <ul class="rel-items">
              <li v-for="item in group.items" :key="item.id" class="rel-items__item">
                {{ item.label }}
              </li>
              <li v-if="group.moreCount > 0" class="rel-items__more">
                +{{ group.moreCount }} more
              </li>
            </ul>
          </div>

          <div
            v-for="group in model.relationships.crossLevelDownstream"
            :key="`cd-${group.entityKind}`"
            class="rel-row"
          >
            <div class="rel-row__head">
              <span class="rel-dir rel-dir--down" aria-hidden="true">→</span>
              <span class="rel-row__label">
                {{ groupTitle('downstream', group) }} (cross-layer)
              </span>
              <span class="rel-row__count">{{ group.count }}</span>
            </div>
            <ul class="rel-items">
              <li v-for="item in group.items" :key="item.id" class="rel-items__item">
                {{ item.label }}
              </li>
              <li v-if="group.moreCount > 0" class="rel-items__more">
                +{{ group.moreCount }} more
              </li>
            </ul>
          </div>
        </div>

        <p class="rels__footer">
          {{ model.relationships.totalIncidentEdges }} incident edge{{
            model.relationships.totalIncidentEdges === 1 ? '' : 's'
          }} in total
        </p>

        <!-- Built-in explainer so users can always check what these labels mean -->
        <details class="explainer">
          <summary class="explainer__summary">How to read this panel</summary>
          <dl class="explainer__dl">
            <dt>Upstream</dt>
            <dd>
              Entities whose data flows <strong>into</strong> this node, at the
              same metadata level.
            </dd>
            <dt>Downstream</dt>
            <dd>
              Entities that receive data <strong>from</strong> this node, at the
              same metadata level.
            </dd>
            <dt>Parent</dt>
            <dd>
              A higher-level metadata item that <strong>contains</strong> this node
              (e.g. a dataset is parent to its distributions). This is
              <em>structural hierarchy</em>, not data flow.
            </dd>
            <dt>Child</dt>
            <dd>
              A lower-level metadata item <strong>contained</strong> by this node
              (e.g. a distribution is a child of its dataset). Also structural,
              not data flow.
            </dd>
            <dt>Cross-layer</dt>
            <dd>
              Rare lineage edges that cross metadata layers (e.g. a distribution
              traced directly from a dataset). Kept separate so same-level flow
              stays unambiguous.
            </dd>
          </dl>
        </details>
      </section>

      <!-- ── Edge evidence / audit ──────────────────────────── -->
      <section v-if="model.edgeQuality" class="block" aria-label="Edge evidence and audit">
        <h4 class="block__title">Evidence &amp; audit</h4>
        <p class="block__text">
          <span class="prov"
            >Manual {{ model.edgeQuality.manualEdgeCount }} · Automatic
            {{ model.edgeQuality.automaticEdgeCount }}</span
          >
        </p>
        <p class="block__text">{{ formatEvidenceLine(model) }}</p>
        <p v-if="formatConfidenceRangePct(model.edgeQuality)" class="block__text">
          Confidence: {{ formatConfidenceRangePct(model.edgeQuality) }}
        </p>
        <p v-if="model.edgeQuality.sourcePreview" class="block__meta block__meta--wrap">
          Source: {{ model.edgeQuality.sourcePreview }}
        </p>
        <p v-if="model.edgeQuality.lockedCount > 0" class="block__meta">
          {{ model.edgeQuality.lockedCount }} manual-locked edge(s)
        </p>
        <p
          v-if="model.edgeQuality.latestLastUpdated"
          class="block__text block__text--audit"
        >
          <span class="audit-k">Latest edge update</span>
          {{ formatUpdatedBy(model.edgeQuality.latestUpdatedBy) }} ·
          {{ formatIsoDateTimeShort(model.edgeQuality.latestLastUpdated) }}
        </p>
        <p
          v-else-if="model.incidentEdgeCount > 0"
          class="block__meta"
        >
          No <code>lastUpdated</code> on incident edges in this response.
        </p>
      </section>

      <!-- ── Graph query context ──────────────────────────────── -->
      <section class="block block--muted" aria-label="Graph query context">
        <h4 class="block__title">Graph query</h4>
        <p class="block__text mono tight">
          {{ model.graphDirection }} · {{ model.graphDegreeLabel }} hop{{
            model.graphDegreeLabel === '1' ? '' : 's'
          }}
          · layer {{ model.graphLayer }}
        </p>
        <p v-if="model.centerId" class="block__text mono tight">
          Center: {{ model.centerLabel ?? model.centerId }}
          <span v-if="model.centerLabel" class="center-id">({{ model.centerId }})</span>
        </p>
      </section>
    </template>
  </aside>
</template>

<style scoped>
.panel {
  padding: 0.85rem 1rem 1rem;
  background: var(--dl-surface, #fff);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: var(--dl-radius-md, 10px);
  box-shadow: var(--dl-shadow-card, 0 1px 2px rgba(15, 23, 42, 0.04));
  overflow: visible;
}

.empty {
  color: var(--dl-text-muted, #64748b);
  font-size: 0.8125rem;
  line-height: 1.45;
  padding: 0.35rem 0;
}

.empty p { margin: 0; }

/* ── Header ─────────────────────────────────────────────── */

.head {
  margin-bottom: 0.5rem;
  padding: 0.65rem 0.75rem;
  background: var(--dl-surface-muted, #f8fafc);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: var(--dl-radius-sm, 6px);
}

.head__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.5rem;
}

.head__label {
  font-weight: 600;
  font-size: 0.9375rem;
  color: var(--dl-heading, #0f172a);
  line-height: 1.25;
  letter-spacing: -0.01em;
}

.head__id {
  margin: 0.35rem 0 0;
  display: flex;
  align-items: center;
  gap: 0.35rem;
}

.head__id-key {
  font-size: 0.6rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #94a3b8;
}

.head__id-val {
  font-family: ui-monospace, monospace;
  font-size: 0.75rem;
  color: #475569;
  word-break: break-all;
  background: transparent;
  border: none;
  padding: 0;
}

.pill {
  font-size: 0.65rem;
  font-weight: 700;
  padding: 0.12rem 0.4rem;
  border-radius: 4px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.pill--dataset { background: #dbeafe; color: #1d4ed8; }
.pill--distribution { background: #ede9fe; color: #6d28d9; }
.pill--column { background: #fef3c7; color: #92400e; }
.pill--dataelement { background: #d1fae5; color: #047857; }
.pill--field { background: #fef3c7; color: #92400e; }

.chip {
  font-size: 0.65rem;
  font-weight: 600;
  padding: 0.1rem 0.35rem;
  border-radius: 4px;
}

.chip--center { color: #1d4ed8; background: #eff6ff; }

.sub {
  margin: 0.4rem 0 0;
  font-size: 0.8rem;
  color: #64748b;
}

.sub__k {
  font-weight: 600;
  margin-right: 0.25rem;
}

/* ── Blocks (registry, metadata, evidence, graph query) ── */

.block {
  margin-top: 0.5rem;
  padding: 0.55rem 0.7rem 0.6rem;
  background: var(--dl-surface-muted, #f8fafc);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: var(--dl-radius-sm, 6px);
  overflow: hidden;
}

.block--muted { opacity: 0.75; }

.block__title {
  margin: 0 0 0.35rem;
  font-size: 0.6875rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--dl-heading, #0f172a);
}

.block__text {
  margin: 0 0 0.2rem;
  font-size: 0.8125rem;
  line-height: 1.45;
  color: var(--dl-text, #334155);
  word-break: break-word;
  overflow-wrap: break-word;
}

.block__meta {
  margin: 0.2rem 0 0;
  font-size: 0.75rem;
  color: var(--dl-text-muted, #64748b);
}

.block__meta--wrap {
  word-break: break-all;
  overflow-wrap: break-word;
}

.prov { font-weight: 600; color: #0f172a; }

.block__text--audit {
  margin-top: 0.35rem;
  font-size: 0.78rem;
  color: #475569;
}

.audit-k {
  display: block;
  font-size: 0.68rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #64748b;
  margin-bottom: 0.15rem;
}

.block__warn {
  margin: 0;
  font-size: 0.78rem;
  color: #b45309;
}

.desc {
  margin: 0 0 0.35rem;
  font-size: 0.82rem;
  line-height: 1.45;
  color: #475569;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  overflow: hidden;
  word-break: break-word;
  overflow-wrap: break-word;
}

.muted { color: #94a3b8; }
.center-id { color: #94a3b8; font-size: 0.72rem; }

.dl { margin: 0; }

.row {
  display: grid;
  grid-template-columns: 5.75rem 1fr;
  gap: 0.2rem 0.65rem;
  padding: 0.35rem 0;
  border-bottom: 1px solid var(--dl-border, #e2e8f0);
  font-size: 0.8125rem;
}

.row:last-child { border-bottom: none; }

dt {
  margin: 0;
  color: var(--dl-text-muted, #64748b);
  font-weight: 700;
  font-size: 0.6875rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  align-self: start;
  padding-top: 0.15rem;
}

dd {
  margin: 0;
  color: var(--dl-heading, #0f172a);
  font-weight: 500;
  word-break: break-word;
  overflow-wrap: break-word;
}

.mono {
  font-family: ui-monospace, monospace;
  font-size: 0.78rem;
}

.tight { line-height: 1.35; }

.ok { color: #15803d; font-weight: 600; }
.bad { color: #b45309; font-weight: 600; }

/* ═══════════════════════════════════════════════════════════
   RELATIONSHIPS — the redesigned section
   ═══════════════════════════════════════════════════════════ */

.rels {
  margin-top: 0.5rem;
  padding: 0.6rem 0.75rem 0.7rem;
  background: #fff;
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: var(--dl-radius-sm, 6px);
}

.rels__title {
  margin: 0 0 0.45rem;
  font-size: 0.6875rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--dl-heading, #0f172a);
}

.rels__empty {
  margin: 0;
  font-size: 0.78rem;
  color: #94a3b8;
  font-style: italic;
}

.rels__footer {
  margin: 0.6rem 0 0;
  padding-top: 0.4rem;
  border-top: 1px dashed var(--dl-border, #e2e8f0);
  font-size: 0.7rem;
  color: #94a3b8;
  font-weight: 500;
}

/* ── Relationship group ──────────────────────────────── */

.rel-group {
  margin-bottom: 0.7rem;
  padding: 0.5rem 0.6rem 0.55rem;
  border-radius: 8px;
  border: 1px solid transparent;
  background: #f8fafc;
}

.rel-group:last-of-type { margin-bottom: 0; }

.rel-group--lineage {
  background: linear-gradient(180deg, #eff6ff 0%, #f8fafc 100%);
  border-color: #bfdbfe;
}

.rel-group--structure {
  background: linear-gradient(180deg, #f5f3ff 0%, #fafaf9 100%);
  border-color: #ddd6fe;
}

.rel-group--cross {
  background: linear-gradient(180deg, #fffbeb 0%, #fefce8 100%);
  border-color: #fde68a;
}

.rel-group__head {
  display: flex;
  align-items: flex-start;
  gap: 0.45rem;
  margin-bottom: 0.5rem;
}

.rel-group__swatch {
  flex-shrink: 0;
  display: inline-block;
  width: 0.25rem;
  min-height: 1.75rem;
  border-radius: 2px;
  margin-top: 0.2rem;
}

.rel-group--lineage .rel-group__swatch { background: #3b82f6; }
.rel-group--structure .rel-group__swatch { background: #8b5cf6; }
.rel-group--cross .rel-group__swatch { background: #f59e0b; }

.rel-group__title {
  margin: 0;
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--dl-heading, #0f172a);
  letter-spacing: 0.01em;
  line-height: 1.25;
}

.rel-group__hint {
  margin: 0.15rem 0 0;
  font-size: 0.68rem;
  color: #64748b;
  line-height: 1.35;
}

/* ── Relationship row ────────────────────────────────── */

.rel-row {
  margin-top: 0.4rem;
  padding: 0.35rem 0.5rem 0.4rem;
  background: rgba(255, 255, 255, 0.75);
  border-radius: 6px;
  border: 1px solid rgba(226, 232, 240, 0.7);
}

.rel-row__head {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  margin-bottom: 0.25rem;
}

.rel-row__label {
  flex: 1;
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--dl-heading, #0f172a);
  line-height: 1.25;
}

.rel-row__count {
  font-size: 0.625rem;
  font-weight: 700;
  color: #475569;
  background: #e2e8f0;
  padding: 0.1rem 0.4rem;
  border-radius: 999px;
  min-width: 1.2rem;
  text-align: center;
}

.rel-dir {
  font-family: ui-monospace, monospace;
  font-size: 0.85rem;
  font-weight: 700;
  line-height: 1;
  width: 1rem;
  text-align: center;
  flex-shrink: 0;
}

.rel-dir--up { color: #2563eb; }
.rel-dir--down { color: #059669; }
.rel-dir--parent { color: #7c3aed; }
.rel-dir--child { color: #7c3aed; }

/* ── Item list ──────────────────────────────────────── */

.rel-items {
  list-style: none;
  margin: 0;
  padding: 0 0 0 1.35rem;
}

.rel-items__item {
  position: relative;
  font-size: 0.76rem;
  color: var(--dl-text, #334155);
  line-height: 1.4;
  padding: 0.1rem 0;
  word-break: break-word;
  overflow-wrap: break-word;
}

.rel-items__item::before {
  content: '·';
  position: absolute;
  left: -0.75rem;
  color: #94a3b8;
  font-weight: 700;
}

.rel-items__more {
  font-size: 0.7rem;
  color: #94a3b8;
  font-style: italic;
  padding: 0.1rem 0;
}

/* ── Explainer ──────────────────────────────────────── */

.explainer {
  margin-top: 0.65rem;
  padding: 0.5rem 0.6rem;
  background: #f8fafc;
  border: 1px dashed #cbd5e1;
  border-radius: 6px;
}

.explainer__summary {
  cursor: pointer;
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #64748b;
  user-select: none;
  list-style: none;
}

.explainer__summary::-webkit-details-marker { display: none; }

.explainer__summary::before {
  content: '▸';
  display: inline-block;
  margin-right: 0.35rem;
  font-size: 0.75em;
  transition: transform 0.15s;
}

.explainer[open] .explainer__summary::before {
  transform: rotate(90deg);
}

.explainer__dl {
  margin: 0.5rem 0 0;
  display: grid;
  grid-template-columns: auto 1fr;
  column-gap: 0.6rem;
  row-gap: 0.3rem;
}

.explainer__dl dt {
  font-size: 0.7rem;
  font-weight: 700;
  color: #334155;
  text-transform: none;
  letter-spacing: 0;
  padding-top: 0;
}

.explainer__dl dd {
  margin: 0;
  font-size: 0.72rem;
  line-height: 1.45;
  color: #475569;
  font-weight: 400;
}

.explainer__dl strong { color: #0f172a; font-weight: 600; }
.explainer__dl em { color: #64748b; font-style: italic; }
</style>

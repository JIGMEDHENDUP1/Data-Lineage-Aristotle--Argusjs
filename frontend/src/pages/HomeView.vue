<script setup lang="ts">
import { computed } from 'vue'
import LoadingState from '@/components/feedback/LoadingState.vue'
import { useBackendStatus } from '@/composables/useBackendStatus'
import { useLineageContext } from '@/composables/useLineageContext'
import { argusDiagnostics } from '@/services/argusClient'

const { loading: healthLoading, ok } = useBackendStatus()

const { center, centerLabel, direction, degree } = useLineageContext()

const hasCenterSelected = computed(() => !!center.value)

const centerDisplay = computed(() => {
  if (!center.value) return null
  return centerLabel.value ? `${centerLabel.value} (${center.value})` : center.value
})

const argusStatusLabel = computed(() => {
  switch (argusDiagnostics.status) {
    case 'success': return 'Connected'
    case 'loading': return 'Connecting…'
    case 'timeout': return 'Timed out'
    case 'failed': return 'Failed'
    default: return argusDiagnostics.insideArgusEnv ? 'Pending' : 'Standalone'
  }
})
</script>

<template>
  <div class="page">
    <h1 class="page__title">Data Lineage</h1>
    <p class="page__lead">
      Explore dataset and distribution lineage, inspect metadata, and analyse downstream impact — powered by the Aristotle Metadata Registry.
    </p>

    <!-- Quick navigation cards -->
    <div class="cards">
      <RouterLink to="/lineage" class="action-card action-card--primary">
        <span class="action-card__icon">&#10141;</span>
        <div class="action-card__body">
          <h2 class="action-card__title">Lineage Explorer</h2>
          <p class="action-card__desc">
            <template v-if="hasCenterSelected">
              Continue exploring from
              <strong>{{ centerDisplay }}</strong>
              ({{ direction.toLowerCase() }}, {{ degree }} hops).
            </template>
            <template v-else>
              Visualise upstream and downstream data flow between datasets and distributions.
            </template>
          </p>
        </div>
      </RouterLink>

      <RouterLink to="/impact" class="action-card">
        <span class="action-card__icon">&#9678;</span>
        <div class="action-card__body">
          <h2 class="action-card__title">Impact Analysis</h2>
          <p class="action-card__desc">
            <template v-if="hasCenterSelected">
              Analyse impact from
              <strong>{{ centerDisplay }}</strong>
              &mdash; see all reachable datasets by hop depth.
            </template>
            <template v-else>
              Find all datasets reachable from a center node by following lineage edges.
            </template>
          </p>
        </div>
      </RouterLink>
    </div>

    <!-- Current context summary -->
    <section class="context-card" aria-label="Current lineage context">
      <h2 class="context-card__title">Current context</h2>
      <dl class="ctx-dl">
        <div class="ctx-row">
          <dt>Provider</dt>
          <dd>
            <span class="status-badge status-badge--ok">Aristotle (live)</span>
          </dd>
        </div>
        <div class="ctx-row">
          <dt>ArgusJS</dt>
          <dd>
            <span
              class="status-badge"
              :class="{
                'status-badge--ok': argusDiagnostics.status === 'success',
                'status-badge--warn': argusDiagnostics.status === 'loading',
              }"
            >{{ argusStatusLabel }}</span>
            <span v-if="argusDiagnostics.mdrUrl" class="ctx-name">{{ argusDiagnostics.mdrUrl }}</span>
          </dd>
        </div>
        <div class="ctx-row">
          <dt>Center entity</dt>
          <dd v-if="hasCenterSelected">
            <code>{{ center }}</code>
            <span v-if="centerLabel" class="ctx-name">{{ centerLabel }}</span>
          </dd>
          <dd v-else class="ctx-none">Not selected &mdash; open the Lineage Explorer to begin.</dd>
        </div>
        <div class="ctx-row">
          <dt>Direction</dt>
          <dd>{{ direction }}</dd>
        </div>
        <div class="ctx-row">
          <dt>Degree</dt>
          <dd>{{ degree }} hop{{ degree === '1' ? '' : 's' }}</dd>
        </div>
      </dl>
    </section>

    <!-- Backend status (compact) -->
    <section class="status-card" aria-label="Backend status">
      <h2 class="status-card__title">Backend</h2>
      <LoadingState v-if="healthLoading" label="Checking…" />
      <p v-else-if="ok === true" class="status-card__ok">Reachable</p>
      <p v-else class="status-card__bad">
        Not reachable &mdash; check backend or Argus configuration.
      </p>
    </section>

    <!-- Lineage hierarchy key -->
    <section class="key-card" aria-label="Metadata hierarchy">
      <h2 class="key-card__title">Metadata hierarchy</h2>
      <div class="hierarchy">
        <div class="hierarchy__item">
          <span class="hierarchy__badge hierarchy__badge--dataset">◆ Dataset</span>
          <span class="hierarchy__arrow">&rarr;</span>
          <span class="hierarchy__badge hierarchy__badge--distribution">◈ Distribution</span>
          <span class="hierarchy__arrow">&rarr;</span>
          <span class="hierarchy__badge hierarchy__badge--field">▣ Field / Column</span>
          <span class="hierarchy__arrow">&rarr;</span>
          <span class="hierarchy__badge hierarchy__badge--dataelement">◉ Data Element</span>
        </div>
      </div>
      <p class="key-card__note">
        Datasets own distributions. Distributions contain fields (from
        <code>distributiondataelementpath_set</code>).
        Fields may link to semantic data elements.
        Upstream/downstream refers to confirmed data flow direction;
        structural containment (parent&rarr;child) is shown separately.
      </p>
    </section>
  </div>
</template>

<style scoped>
.page__title {
  font-size: 1.5rem;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--dl-heading, #0f172a);
  margin: 0 0 0.35rem;
}

.page__lead {
  margin: 0 0 1.25rem;
  color: var(--dl-text-muted, #64748b);
  line-height: 1.55;
  max-width: 64ch;
  font-size: 0.9rem;
}

code {
  font-size: 0.85em;
  background: var(--dl-surface-inset, #f1f5f9);
  padding: 0.12em 0.4em;
  border-radius: 6px;
  border: 1px solid var(--dl-border, #e2e8f0);
  color: var(--dl-heading, #0f172a);
}

.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
  gap: 0.85rem;
  margin-bottom: 1.15rem;
}

.action-card {
  display: flex;
  gap: 0.85rem;
  padding: 1rem 1.15rem;
  background: var(--dl-surface, #fff);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: 12px;
  text-decoration: none;
  color: inherit;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
  transition: box-shadow 0.2s, border-color 0.2s, transform 0.15s;
}

.action-card:hover {
  box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08);
  border-color: var(--dl-border-strong, #cbd5e1);
  transform: translateY(-2px);
}

.action-card--primary {
  border-left: 3px solid #3b82f6;
}

.action-card__icon {
  font-size: 1.5rem;
  flex-shrink: 0;
  width: 2.25rem;
  height: 2.25rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: var(--dl-surface-inset, #f1f5f9);
}

.action-card__body { flex: 1; min-width: 0; }

.action-card__title {
  margin: 0 0 0.25rem;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--dl-heading, #0f172a);
}

.action-card__desc {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--dl-text-muted, #64748b);
  line-height: 1.45;
}

.action-card__desc strong {
  color: var(--dl-heading, #0f172a);
  font-weight: 600;
}

.context-card {
  background: var(--dl-surface, #fff);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: 12px;
  padding: 0.85rem 1.1rem;
  margin-bottom: 0.85rem;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
}

.context-card__title {
  margin: 0 0 0.55rem;
  font-size: 0.6875rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--dl-text-muted, #64748b);
}

.ctx-dl { margin: 0; }

.ctx-row {
  display: grid;
  grid-template-columns: 7.5rem 1fr;
  gap: 0.65rem;
  padding: 0.35rem 0;
  border-bottom: 1px solid var(--dl-border, #e2e8f0);
  font-size: 0.8125rem;
}

.ctx-row:last-child { border-bottom: none; }

.ctx-row dt {
  margin: 0;
  color: var(--dl-text-muted, #64748b);
  font-weight: 600;
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding-top: 0.1rem;
}

.ctx-row dd { margin: 0; color: var(--dl-heading, #0f172a); }

.ctx-name {
  margin-left: 0.35rem;
  color: var(--dl-text-muted, #64748b);
  font-size: 0.8rem;
}

.ctx-none {
  color: var(--dl-text-muted, #64748b);
  font-style: italic;
}

.status-badge {
  display: inline-block;
  padding: 0.1rem 0.45rem;
  border-radius: 4px;
  font-size: 0.78rem;
  font-weight: 600;
  background: #f1f5f9;
  color: #475569;
}

.status-badge--ok { background: #dcfce7; color: #15803d; }
.status-badge--warn { background: #fef9c3; color: #854d0e; }

.status-card {
  background: var(--dl-surface, #fff);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: 12px;
  padding: 0.75rem 1.1rem;
  margin-bottom: 0.85rem;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
}

.status-card__title {
  margin: 0 0 0.35rem;
  font-size: 0.6875rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--dl-text-muted, #64748b);
}

.status-card__ok { margin: 0; font-size: 0.85rem; color: #15803d; font-weight: 600; }
.status-card__bad { margin: 0; font-size: 0.85rem; color: #b45309; }

.key-card {
  background: var(--dl-surface, #fff);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: 12px;
  padding: 0.85rem 1.1rem;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
}

.key-card__title {
  margin: 0 0 0.55rem;
  font-size: 0.6875rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--dl-text-muted, #64748b);
}

.hierarchy { margin-bottom: 0.65rem; }

.hierarchy__item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}

.hierarchy__badge {
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 0.2rem 0.5rem;
  border-radius: 6px;
}

.hierarchy__badge--dataset { background: #dbeafe; color: #1d4ed8; }
.hierarchy__badge--distribution { background: #ede9fe; color: #6d28d9; }
.hierarchy__badge--field { background: #fef3c7; color: #92400e; }
.hierarchy__badge--dataelement { background: #d1fae5; color: #047857; }

.hierarchy__arrow { color: var(--dl-text-muted, #94a3b8); font-weight: 600; }

.key-card__note {
  margin: 0;
  font-size: 0.78rem;
  line-height: 1.5;
  color: var(--dl-text-muted, #64748b);
}
</style>

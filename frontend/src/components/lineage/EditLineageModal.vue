<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import ApiErrorAlert from '@/components/feedback/ApiErrorAlert.vue'
import EntityIdPickerField from '@/components/lineage/EntityIdPickerField.vue'
import {
  formatConfidencePercent01,
  formatIsoDateTimeShort,
  graphLineageProvenance,
} from '@/lib/lineageEvidenceAuditUi'
import { ApiError } from '@/services/apiClient'
import { postLineageEdges } from '@/services/lineageApi'
import type { LineageExplorerLevel } from '@/types/lineageExplorerLevel'
import type { LineageEdgeDto } from '@/types/lineage'
import type { GraphRenderEdge } from '@/types/graphRenderModel'
import type { EntityType } from '@/types/entity'

const open = defineModel<boolean>('open', { default: false })

const props = defineProps<{
  lineageLevel: LineageExplorerLevel
  edges: GraphRenderEdge[]
  labelFor: (nodeId: string) => string
}>()

const emit = defineEmits<{
  saved: []
}>()

// ── State ──────────────────────────────────────────────────
const mode = ref<'add' | 'remove' | 'list'>('list')
const fromId = ref('')
const toId = ref('')
const rationale = ref('')
const removeEdgeId = ref('')
const confirmRemove = ref(false)

const saving = ref(false)
const saveError = ref<string | null>(null)
const saveErrorStatus = ref<number | null>(null)
const lastSuccess = ref<string | null>(null)

const entityType = computed((): EntityType =>
  props.lineageLevel === 'DISTRIBUTION' ? 'DISTRIBUTION' : 'DATASET'
)

const layerKind = computed(() =>
  props.lineageLevel === 'DISTRIBUTION' ? 'DISTRIBUTION' : 'DATASET'
)

const layerLabel = computed(() =>
  props.lineageLevel === 'DISTRIBUTION' ? 'Distribution' : 'Dataset'
)

const canEditLayer = computed(
  () => props.lineageLevel === 'DATASET' || props.lineageLevel === 'DISTRIBUTION'
)

const scopeForApi = computed(() =>
  props.lineageLevel === 'DISTRIBUTION' ? 'distribution' : 'dataset'
)

// ── Edge list ──────────────────────────────────────────────
const lineageEdges = computed(() =>
  props.edges.filter((e) => {
    // Show edges in the current layer, excluding structural containment
    if (e.entityKind !== layerKind.value) return false
    if (e.edgeKind === 'DATASET_TO_DISTRIBUTION') return false
    return true
  })
)

const selectedRemoveEdge = computed(() =>
  lineageEdges.value.find((e) => e.id === removeEdgeId.value)
)

function auditFor(edge: GraphRenderEdge | undefined): LineageEdgeDto['audit'] | null {
  if (!edge?.raw || typeof edge.raw !== 'object') return null
  const r = edge.raw as LineageEdgeDto
  return r.audit ?? null
}

// ── Actions ────────────────────────────────────────────────

function resetForm() {
  mode.value = 'list'
  fromId.value = ''
  toId.value = ''
  rationale.value = ''
  removeEdgeId.value = ''
  confirmRemove.value = false
  saveError.value = null
  saveErrorStatus.value = null
  lastSuccess.value = null
}

function switchToAdd() {
  mode.value = 'add'
  saveError.value = null
  lastSuccess.value = null
}

function switchToRemove(edgeId?: string) {
  mode.value = 'remove'
  removeEdgeId.value = edgeId || ''
  confirmRemove.value = false
  saveError.value = null
  lastSuccess.value = null
}

function switchToList() {
  mode.value = 'list'
  saveError.value = null
}

function onGlobalKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') close()
}

onUnmounted(() => window.removeEventListener('keydown', onGlobalKeydown))

watch(open, (v) => {
  if (v) {
    resetForm()
    window.addEventListener('keydown', onGlobalKeydown)
  } else {
    window.removeEventListener('keydown', onGlobalKeydown)
  }
})

function close() {
  open.value = false
}

async function submitAdd() {
  saveError.value = null
  saveErrorStatus.value = null
  lastSuccess.value = null

  if (!fromId.value || !toId.value) {
    saveError.value = 'Select both a source and a target.'
    return
  }
  if (fromId.value === toId.value) {
    saveError.value = 'Source and target must be different entities.'
    return
  }

  saving.value = true
  try {
    await postLineageEdges({
      operations: [
        {
          op: 'add',
          scope: scopeForApi.value,
          from: fromId.value,
          to: toId.value,
          edgeKind: 'PROVENANCE',
          ...(rationale.value.trim() ? { rationale: rationale.value.trim() } : {}),
          source: 'manual.ui',
          evidenceRef: { kind: 'MANUAL_ASSERTION' },
        },
      ],
    })
    lastSuccess.value = `Lineage added: ${props.labelFor(fromId.value)} → ${props.labelFor(toId.value)}`
    fromId.value = ''
    toId.value = ''
    rationale.value = ''
    emit('saved')
  } catch (e) {
    if (e instanceof ApiError) {
      saveError.value = e.message
      saveErrorStatus.value = e.status
    } else if (e instanceof Error) {
      saveError.value = e.message
    } else {
      saveError.value = 'Save failed'
    }
  } finally {
    saving.value = false
  }
}

async function submitRemove() {
  saveError.value = null
  saveErrorStatus.value = null
  lastSuccess.value = null

  if (!removeEdgeId.value) {
    saveError.value = 'Select an edge to remove.'
    return
  }
  if (!confirmRemove.value) {
    saveError.value = 'Check the confirmation box before removing.'
    return
  }

  saving.value = true
  try {
    await postLineageEdges({
      operations: [{ op: 'remove', edgeId: removeEdgeId.value }],
    })
    const edge = selectedRemoveEdge.value
    lastSuccess.value = edge
      ? `Removed: ${props.labelFor(edge.fromId)} → ${props.labelFor(edge.toId)}`
      : `Removed edge ${removeEdgeId.value}`
    removeEdgeId.value = ''
    confirmRemove.value = false
    mode.value = 'list'
    emit('saved')
  } catch (e) {
    if (e instanceof ApiError) {
      saveError.value = e.message
      saveErrorStatus.value = e.status
    } else if (e instanceof Error) {
      saveError.value = e.message
    } else {
      saveError.value = 'Remove failed'
    }
  } finally {
    saving.value = false
  }
}

function edgeKindLabel(kind: string): string {
  if (kind.startsWith('PROVENANCE:')) return kind.slice(11)
  if (kind === 'PROVENANCE') return 'Provenance'
  if (kind.startsWith('DIST_PROVENANCE:')) return kind.slice(16)
  if (kind === 'DIST_PROVENANCE') return 'Dist provenance'
  if (kind === 'COLUMN_FLOW') return 'Column flow'
  return kind.replace(/_/g, ' ').toLowerCase()
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="backdrop"
      role="presentation"
      @click.self="close"
    >
      <div
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-lineage-title"
      >
        <!-- Header -->
        <header class="modal__head">
          <h2 id="edit-lineage-title" class="modal__title">
            {{ layerLabel }} Lineage
          </h2>
          <button type="button" class="icon-btn" aria-label="Close" @click="close">×</button>
        </header>

        <div v-if="!canEditLayer" class="banner">
          Lineage editing is available for dataset or distribution layers.
        </div>

        <template v-else>
          <!-- Tabs -->
          <div class="tabs" role="tablist">
            <button
              type="button"
              role="tab"
              :aria-selected="mode === 'list'"
              class="tab"
              :class="{ 'tab--on': mode === 'list' }"
              @click="switchToList"
            >
              Edges ({{ lineageEdges.length }})
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="mode === 'add'"
              class="tab"
              :class="{ 'tab--on': mode === 'add' }"
              @click="switchToAdd"
            >
              Add
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="mode === 'remove'"
              class="tab"
              :class="{ 'tab--on': mode === 'remove' }"
              @click="switchToRemove()"
            >
              Remove
            </button>
          </div>

          <!-- Success banner -->
          <div v-if="lastSuccess" class="success-banner">
            {{ lastSuccess }}
          </div>

          <div class="body">
            <!-- ═══════════════ LIST TAB ═══════════════ -->
            <template v-if="mode === 'list'">
              <p v-if="lineageEdges.length === 0" class="empty">
                No {{ layerLabel.toLowerCase() }} lineage edges in the current graph.
                Switch to the <strong>Add</strong> tab to create one.
              </p>
              <div v-else class="edge-list">
                <div
                  v-for="e in lineageEdges"
                  :key="e.id"
                  class="edge-card"
                >
                  <div class="edge-card__flow">
                    <span class="edge-card__node">{{ labelFor(e.fromId) }}</span>
                    <span class="edge-card__arrow">→</span>
                    <span class="edge-card__node">{{ labelFor(e.toId) }}</span>
                  </div>
                  <div class="edge-card__meta">
                    <span class="edge-pill">{{ edgeKindLabel(e.edgeKind) }}</span>
                    <span class="edge-pill edge-pill--muted">{{ graphLineageProvenance(e.evidenceType, e.manualLocked) }}</span>
                    <span v-if="e.confidence != null" class="edge-pill edge-pill--muted">
                      {{ formatConfidencePercent01(e.confidence) }}
                    </span>
                    <span v-if="e.lastUpdated" class="edge-card__date">
                      {{ formatIsoDateTimeShort(e.lastUpdated) }}
                    </span>
                  </div>
                  <button
                    type="button"
                    class="edge-card__remove"
                    title="Remove this edge"
                    @click="switchToRemove(e.id)"
                  >
                    Remove
                  </button>
                </div>
              </div>
            </template>

            <!-- ═══════════════ ADD TAB ═══════════════ -->
            <template v-if="mode === 'add'">
              <p class="section-desc">
                Add a {{ layerLabel.toLowerCase() }}-to-{{ layerLabel.toLowerCase() }} lineage edge.
                This writes to the target's <code>provenance_set</code> in Aristotle.
              </p>

              <EntityIdPickerField
                v-model="fromId"
                label="Source (upstream)"
                :entity-type="entityType"
                :disabled="saving"
              />
              <EntityIdPickerField
                v-model="toId"
                label="Target (downstream)"
                :entity-type="entityType"
                :disabled="saving"
              />

              <div class="field">
                <label class="label" for="add-rationale">Rationale (optional)</label>
                <textarea
                  id="add-rationale"
                  v-model="rationale"
                  class="textarea"
                  rows="2"
                  :disabled="saving"
                  placeholder="Why this lineage relationship exists…"
                />
              </div>

              <div class="info-box">
                <p class="info-box__text">
                  Data flows from <strong>Source</strong> into <strong>Target</strong>.
                  The edge is stored as provenance on the target {{ layerLabel.toLowerCase() }}.
                </p>
              </div>

              <ApiErrorAlert
                v-if="saveError"
                class="alert"
                :message="saveError"
                :status="saveErrorStatus"
              />

              <div class="actions">
                <button type="button" class="btn btn--ghost" :disabled="saving" @click="switchToList">
                  Back
                </button>
                <button
                  type="button"
                  class="btn btn--primary"
                  :disabled="saving || !fromId || !toId"
                  @click="submitAdd"
                >
                  {{ saving ? 'Saving…' : 'Add lineage' }}
                </button>
              </div>
            </template>

            <!-- ═══════════════ REMOVE TAB ═══════════════ -->
            <template v-if="mode === 'remove'">
              <p class="section-desc">
                Select an edge to remove from Aristotle's provenance metadata.
              </p>

              <div class="field">
                <label class="label" for="remove-edge-select">Edge to remove</label>
                <select
                  id="remove-edge-select"
                  v-model="removeEdgeId"
                  class="select"
                  :disabled="saving"
                >
                  <option value="">— Select an edge —</option>
                  <option v-for="e in lineageEdges" :key="e.id" :value="e.id">
                    {{ labelFor(e.fromId) }}  →  {{ labelFor(e.toId) }}  ·  {{ edgeKindLabel(e.edgeKind) }}
                  </option>
                </select>
              </div>

              <!-- Selected edge detail -->
              <div v-if="selectedRemoveEdge" class="remove-detail">
                <div class="remove-detail__flow">
                  <span class="remove-detail__node">{{ labelFor(selectedRemoveEdge.fromId) }}</span>
                  <span class="remove-detail__arrow">→</span>
                  <span class="remove-detail__node">{{ labelFor(selectedRemoveEdge.toId) }}</span>
                </div>

                <dl class="detail-dl">
                  <div class="detail-row">
                    <dt>Type</dt>
                    <dd>{{ edgeKindLabel(selectedRemoveEdge.edgeKind) }}</dd>
                  </div>
                  <div class="detail-row">
                    <dt>Provenance</dt>
                    <dd>{{ graphLineageProvenance(selectedRemoveEdge.evidenceType, selectedRemoveEdge.manualLocked) }}</dd>
                  </div>
                  <div class="detail-row">
                    <dt>Evidence</dt>
                    <dd>{{ selectedRemoveEdge.evidenceType }}</dd>
                  </div>
                  <div v-if="selectedRemoveEdge.confidence != null" class="detail-row">
                    <dt>Confidence</dt>
                    <dd>{{ formatConfidencePercent01(selectedRemoveEdge.confidence) }}</dd>
                  </div>
                  <div v-if="selectedRemoveEdge.lastUpdated" class="detail-row">
                    <dt>Last updated</dt>
                    <dd>{{ formatIsoDateTimeShort(selectedRemoveEdge.lastUpdated) }}</dd>
                  </div>
                  <div v-if="selectedRemoveEdge.updatedBy" class="detail-row">
                    <dt>Updated by</dt>
                    <dd>{{ selectedRemoveEdge.updatedBy }}</dd>
                  </div>
                  <template v-if="auditFor(selectedRemoveEdge)?.rationale">
                    <div class="detail-row">
                      <dt>Rationale</dt>
                      <dd>{{ auditFor(selectedRemoveEdge)?.rationale }}</dd>
                    </div>
                  </template>
                </dl>

                <label class="confirm-label">
                  <input
                    v-model="confirmRemove"
                    type="checkbox"
                    class="confirm-checkbox"
                    :disabled="saving"
                  />
                  <span>I want to remove this lineage edge</span>
                </label>
              </div>

              <p v-else-if="lineageEdges.length === 0" class="empty">
                No removable edges in the current graph.
              </p>

              <ApiErrorAlert
                v-if="saveError"
                class="alert"
                :message="saveError"
                :status="saveErrorStatus"
              />

              <div class="actions">
                <button type="button" class="btn btn--ghost" :disabled="saving" @click="switchToList">
                  Back
                </button>
                <button
                  type="button"
                  class="btn btn--danger"
                  :disabled="saving || !removeEdgeId || !confirmRemove"
                  @click="submitRemove"
                >
                  {{ saving ? 'Removing…' : 'Remove edge' }}
                </button>
              </div>
            </template>
          </div>
        </template>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 2rem 1rem;
  overflow-y: auto;
}

.modal {
  width: min(36rem, 100%);
  background: #fff;
  border-radius: 12px;
  border: 1px solid #e2e8f0;
  box-shadow: 0 18px 50px rgba(15, 23, 42, 0.18);
  overflow: hidden;
}

.modal__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.85rem 1.1rem;
  border-bottom: 1px solid #e2e8f0;
}

.modal__title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
}

.icon-btn {
  border: none;
  background: transparent;
  font-size: 1.5rem;
  line-height: 1;
  cursor: pointer;
  color: #64748b;
  padding: 0.15rem 0.35rem;
}

.icon-btn:hover {
  color: #0f172a;
}

.banner {
  padding: 0.85rem 1.1rem;
  background: #fffbeb;
  color: #92400e;
  font-size: 0.88rem;
}

.tabs {
  display: flex;
  gap: 0;
  border-bottom: 1px solid #e2e8f0;
}

.tab {
  flex: 1;
  padding: 0.55rem 0.75rem;
  border: none;
  background: #f8fafc;
  font-size: 0.82rem;
  cursor: pointer;
  color: #64748b;
  font-weight: 500;
  transition: background 0.1s, color 0.1s;
}

.tab:hover:not(.tab--on) {
  background: #f1f5f9;
  color: #334155;
}

.tab--on {
  background: #fff;
  color: #0f172a;
  font-weight: 600;
  box-shadow: inset 0 -2px 0 #2563eb;
}

.success-banner {
  padding: 0.55rem 1.1rem;
  background: #f0fdf4;
  border-bottom: 1px solid #bbf7d0;
  color: #15803d;
  font-size: 0.82rem;
  font-weight: 500;
}

.body {
  padding: 1rem 1.1rem 1rem;
  max-height: min(70vh, 32rem);
  overflow-y: auto;
}

.section-desc {
  margin: 0 0 0.85rem;
  font-size: 0.82rem;
  color: #475569;
  line-height: 1.5;
}

.section-desc code {
  font-size: 0.82em;
  background: #f1f5f9;
  padding: 0.1em 0.3em;
  border-radius: 3px;
  color: #0f172a;
}

.empty {
  padding: 1rem 0;
  text-align: center;
  font-size: 0.85rem;
  color: #94a3b8;
  line-height: 1.5;
}

.empty strong {
  color: #64748b;
}

/* ── Edge list ──────────────────────────────── */

.edge-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.edge-card {
  padding: 0.6rem 0.75rem;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #fff;
  position: relative;
  transition: border-color 0.1s;
}

.edge-card:hover {
  border-color: #cbd5e1;
}

.edge-card__flow {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
  margin-bottom: 0.35rem;
}

.edge-card__node {
  font-weight: 600;
  font-size: 0.82rem;
  color: #0f172a;
}

.edge-card__arrow {
  color: #94a3b8;
  font-weight: 600;
  font-size: 0.85rem;
}

.edge-card__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
  align-items: center;
}

.edge-pill {
  font-size: 0.65rem;
  font-weight: 600;
  padding: 0.12rem 0.4rem;
  border-radius: 4px;
  background: #e0e7ff;
  color: #3730a3;
}

.edge-pill--muted {
  background: #f1f5f9;
  color: #475569;
  font-weight: 500;
}

.edge-card__date {
  font-size: 0.65rem;
  color: #94a3b8;
  font-family: ui-monospace, monospace;
}

.edge-card__remove {
  position: absolute;
  top: 0.55rem;
  right: 0.6rem;
  padding: 0.2rem 0.5rem;
  border: 1px solid #fecaca;
  border-radius: 4px;
  background: #fff;
  color: #dc2626;
  font-size: 0.68rem;
  font-weight: 600;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s;
}

.edge-card:hover .edge-card__remove {
  opacity: 1;
}

.edge-card__remove:hover {
  background: #fef2f2;
  border-color: #f87171;
}

/* ── Add form ───────────────────────────────── */

.field {
  margin-bottom: 0.75rem;
}

.label {
  display: block;
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #64748b;
  margin-bottom: 0.3rem;
}

.select,
.textarea {
  width: 100%;
  padding: 0.5rem 0.6rem;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  font-size: 0.88rem;
  font-family: inherit;
  background: #fff;
  color: #0f172a;
  box-sizing: border-box;
}

.textarea {
  resize: vertical;
  min-height: 3rem;
}

.select:focus-visible,
.textarea:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 1px;
}

.info-box {
  margin: 0.5rem 0 0.85rem;
  padding: 0.55rem 0.75rem;
  border-radius: 6px;
  border: 1px solid #e0e7ff;
  background: #f5f7ff;
}

.info-box__text {
  margin: 0;
  font-size: 0.78rem;
  color: #475569;
  line-height: 1.45;
}

.info-box__text strong {
  color: #1d4ed8;
}

/* ── Remove form ────────────────────────────── */

.remove-detail {
  margin: 0.65rem 0;
  padding: 0.75rem;
  border: 1px solid #fecaca;
  border-radius: 8px;
  background: #fff5f5;
}

.remove-detail__flow {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
  margin-bottom: 0.5rem;
}

.remove-detail__node {
  font-weight: 600;
  font-size: 0.85rem;
  color: #0f172a;
}

.remove-detail__arrow {
  color: #dc2626;
  font-weight: 700;
}

.detail-dl {
  margin: 0;
}

.detail-row {
  display: grid;
  grid-template-columns: 6rem 1fr;
  gap: 0.2rem 0.5rem;
  font-size: 0.78rem;
  padding: 0.2rem 0;
  border-bottom: 1px solid #fee2e2;
}

.detail-row:last-child {
  border-bottom: none;
}

.detail-row dt {
  margin: 0;
  color: #64748b;
  font-weight: 600;
  font-size: 0.68rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.detail-row dd {
  margin: 0;
  color: #0f172a;
}

.confirm-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.65rem;
  padding: 0.5rem 0.65rem;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 6px;
  font-size: 0.82rem;
  color: #991b1b;
  font-weight: 500;
  cursor: pointer;
}

.confirm-checkbox {
  width: 1rem;
  height: 1rem;
  accent-color: #dc2626;
  cursor: pointer;
}

/* ── Actions ────────────────────────────────── */

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 0.85rem;
  padding-top: 0.75rem;
  border-top: 1px solid #f1f5f9;
}

.btn {
  padding: 0.5rem 1rem;
  border-radius: 6px;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid #cbd5e1;
  transition: background 0.1s, color 0.1s;
}

.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn--ghost {
  background: #fff;
  color: #334155;
}

.btn--ghost:hover:not(:disabled) {
  background: #f8fafc;
}

.btn--primary {
  background: #2563eb;
  border-color: #2563eb;
  color: #fff;
}

.btn--primary:hover:not(:disabled) {
  background: #1d4ed8;
}

.btn--danger {
  background: #dc2626;
  border-color: #dc2626;
  color: #fff;
}

.btn--danger:hover:not(:disabled) {
  background: #b91c1c;
}

.alert {
  margin-top: 0.5rem;
}
</style>

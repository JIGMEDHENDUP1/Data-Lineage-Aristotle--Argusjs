<script setup lang="ts">
import { computed, ref } from 'vue'
import ApiErrorAlert from '@/components/feedback/ApiErrorAlert.vue'
import LoadingState from '@/components/feedback/LoadingState.vue'
import LineageGraphView from '@/components/lineage/graph/LineageGraphView.vue'
import LineageExplorerToolbar from '@/components/lineage/LineageExplorerToolbar.vue'
import LineageColumnLineageSection from '@/components/lineage/LineageColumnLineageSection.vue'
import EditLineageModal from '@/components/lineage/EditLineageModal.vue'
import LineageNodeDetailsPanel from '@/components/lineage/LineageNodeDetailsPanel.vue'
import { useLineageExplorerGraph } from '@/composables/useLineageExplorerGraph'
import { useLineageNodeEntityDetail } from '@/composables/useLineageNodeEntityDetail'
import { buildLineageNodeDetailsModel } from '@/lib/buildLineageNodeDetailsModel'
import type { EntityType } from '@/types/entity'

const {
  center,
  centerType,
  direction,
  degree,
  selectedNodeId,
  graphData,
  graphRenderPayload,
  graphLoading,
  graphError,
  graphErrorStatus,
  centerOptions,
  selectedRenderNode,
  isEmptyGraph,
  centerHistory,
  canGoBack,
  selectCenter,
  selectNode,
  goBack,
  jumpToHistoryIndex,
  refresh,
  searchLoading,
  searchOnDemand,
  onSearchBlur,
} = useLineageExplorerGraph()

const { getEnrichmentState } = useLineageNodeEntityDetail(selectedRenderNode)

const nodeDetailsModel = computed(() =>
  buildLineageNodeDetailsModel({
    node: selectedRenderNode.value,
    payload: graphRenderPayload.value,
    graphDirection: graphData.value?.direction ?? direction.value,
    graphDegreeParam: degree.value,
    graphDegreeNumeric: graphData.value?.degree,
    enrichment: getEnrichmentState(),
  })
)

const editLineageOpen = ref(false)
const drawerOpen = computed(() => !!selectedNodeId.value)

function closeDrawer() {
  selectedNodeId.value = null
}

function labelForGraphNode(id: string) {
  const n = graphRenderPayload.value?.nodes.find((x) => x.id === id)
  return n?.label ?? id
}

function onSelectCenter(id: string, type: EntityType) {
  selectCenter(id, type)
}

const lineageLevel = computed(() => centerType.value === 'DISTRIBUTION' ? 'DISTRIBUTION' as const : 'DATASET' as const)

// Current center's label + type for the trail display
const currentCenterLabel = computed(() => {
  if (!center.value) return ''
  const node = graphRenderPayload.value?.nodes.find((n) => n.id === center.value)
  return node?.label ?? centerOptions.value.find((o) => o.id === center.value)?.name ?? center.value
})

const centerTypeLabel = computed(() =>
  centerType.value === 'DISTRIBUTION' ? 'Distribution' : 'Dataset'
)
</script>

<template>
  <div class="page">
    <!-- Top bar: title + toolbar -->
    <div class="page__top">
      <header class="page__header">
        <h1 class="page__title">Lineage Explorer</h1>
        <p class="page__sub">
          Search for a metadata item to set the initial center. Click any node in the graph to
          recenter around it and reveal everything connected to that item.
        </p>
      </header>

      <LineageExplorerToolbar
        v-model:center="center"
        v-model:direction="direction"
        v-model:degree="degree"
        :center-options="centerOptions"
        :loading="graphLoading"
        :search-loading="searchLoading"
        :search-on-demand="searchOnDemand"
        :search-on-blur="onSearchBlur"
        @refresh="refresh"
        @select-center="onSelectCenter"
      />

      <!-- Exploration trail (back button + breadcrumbs + current center) -->
      <nav
        v-if="center"
        class="trail"
        aria-label="Exploration trail"
      >
        <button
          type="button"
          class="trail__back"
          :disabled="!canGoBack"
          :title="canGoBack ? 'Go back to previous center' : 'No previous center'"
          @click="goBack"
        >
          <span class="trail__back-icon" aria-hidden="true">&larr;</span>
          <span>Back</span>
        </button>

        <div class="trail__crumbs" role="list">
          <template v-for="(item, i) in centerHistory" :key="`${item.id}-${i}`">
            <button
              type="button"
              class="trail__crumb"
              role="listitem"
              :title="`Jump back to ${item.label}`"
              @click="jumpToHistoryIndex(i)"
            >
              <span
                class="trail__crumb-dot"
                :class="`trail__crumb-dot--${item.type.toLowerCase()}`"
                aria-hidden="true"
              ></span>
              <span class="trail__crumb-label">{{ item.label }}</span>
            </button>
            <span class="trail__sep" aria-hidden="true">&rsaquo;</span>
          </template>

          <div class="trail__current" role="listitem" aria-current="true">
            <span
              class="trail__crumb-dot trail__crumb-dot--current"
              :class="`trail__crumb-dot--${centerType.toLowerCase()}`"
              aria-hidden="true"
            ></span>
            <span class="trail__current-type">{{ centerTypeLabel }}</span>
            <span class="trail__current-label">{{ currentCenterLabel }}</span>
          </div>
        </div>
      </nav>
    </div>

    <!-- Main content area: graph + optional drawer side-by-side -->
    <div class="page__body">
      <!-- Graph area -->
      <div class="page__graph">
        <ApiErrorAlert
          v-if="graphError"
          class="alert"
          :message="graphError"
          :status="graphErrorStatus"
        />

        <LoadingState v-else-if="graphLoading" class="state" label="Loading lineage graph…" />

        <div v-else class="canvas">
          <div class="canvas__bar">
            <div class="canvas__stats" v-if="graphData">
              <span class="canvas__stat">{{ graphData.nodes.length }} nodes</span>
              <span class="canvas__stat-sep">·</span>
              <span class="canvas__stat">{{ graphData.edges.length }} edges</span>
              <span class="canvas__stat-sep">·</span>
              <span class="canvas__hint">Click any node to recenter</span>
            </div>
            <button type="button" class="edit-btn" @click="editLineageOpen = true">
              Edit lineage…
            </button>
          </div>

          <div class="canvas__graph-scroll">
            <LineageGraphView
              v-if="graphRenderPayload"
              :payload="graphRenderPayload"
              :selected-id="selectedNodeId"
              @select="selectNode"
            />
          </div>

          <div v-if="!graphRenderPayload" class="empty">
            <p>No graph loaded. Use the search bar above to find an entity.</p>
          </div>

          <div v-if="graphRenderPayload && isEmptyGraph" class="empty-banner" role="status">
            <strong>Empty neighborhood</strong>
            <span> — No lineage edges found within the selected direction and depth.</span>
          </div>
        </div>
      </div>

      <!-- Side drawer -->
      <Transition name="drawer">
        <aside v-if="drawerOpen" class="drawer" aria-label="Node details drawer">
          <div class="drawer__head">
            <span class="drawer__title">Node details</span>
            <button type="button" class="drawer__close" title="Close" @click="closeDrawer">
              &times;
            </button>
          </div>
          <div class="drawer__body">
            <LineageNodeDetailsPanel :model="nodeDetailsModel" />
            <!--
              HIERARCHY DEPTH RULE
              ────────────────────
              Columns / paths / data elements are only shown when the
              selected node is a DISTRIBUTION. Datasets are a higher
              level of the hierarchy; their drawer stays at dataset +
              first-level-children depth and never surfaces column or
              data-element level information.
            -->
            <LineageColumnLineageSection
              v-if="selectedRenderNode && selectedRenderNode.entityKind === 'DISTRIBUTION'"
              :selected-node="selectedRenderNode"
              :direction="direction"
              :degree="degree"
              :graph-payload="graphRenderPayload"
            />
          </div>
        </aside>
      </Transition>
    </div>

    <EditLineageModal
      v-model:open="editLineageOpen"
      :lineage-level="lineageLevel"
      :edges="graphRenderPayload?.edges ?? []"
      :label-for="labelForGraphNode"
      @saved="refresh"
    />
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.page__top {
  flex-shrink: 0;
}

.page__header {
  margin-bottom: 0.55rem;
}

.page__title {
  font-size: 1.25rem;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--dl-heading, #0f172a);
  margin: 0;
}

.page__sub {
  margin: 0.2rem 0 0;
  font-size: 0.8rem;
  color: var(--dl-text-muted, #94a3b8);
}

.page__body {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  gap: 0.75rem;
  margin-top: 0.5rem;
}

.page__graph {
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.alert { margin-top: 0.75rem; }
.state { margin-top: 0.75rem; }

.canvas {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--dl-surface, #fff);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: 12px;
  padding: 0.5rem 0.75rem 0.75rem;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
}

.canvas__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.35rem;
  flex-shrink: 0;
}

.canvas__stats {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  font-size: 0.7rem;
  color: #94a3b8;
}

.canvas__stat { font-weight: 600; }
.canvas__stat-sep { color: #cbd5e1; }
.canvas__hint { font-style: italic; color: #94a3b8; }

.canvas__graph-scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
  border-radius: 8px;
}

.edit-btn {
  padding: 0.3rem 0.65rem;
  font-size: 0.78rem;
  font-weight: 600;
  border-radius: 8px;
  border: 1px solid var(--dl-border-strong, #cbd5e1);
  background: var(--dl-surface, #fff);
  color: var(--dl-text, #334155);
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  transition: all 0.15s;
}

.edit-btn:hover:not(:disabled) {
  background: var(--dl-accent-soft, #eff6ff);
  border-color: rgba(37, 99, 235, 0.35);
  color: var(--dl-accent-strong, #1d4ed8);
}

.empty {
  color: #64748b;
  font-size: 0.9rem;
  padding: 1rem 0;
}

.empty-banner {
  margin-top: 0.85rem;
  padding: 0.65rem 0.85rem;
  border-radius: 8px;
  background: #f8fafc;
  border: 1px dashed #cbd5e1;
  font-size: 0.85rem;
  color: #475569;
  flex-shrink: 0;
}

.empty-banner strong { color: #0f172a; }

/* ═══════════════════════════════════════════════════════════
   EXPLORATION TRAIL (breadcrumbs + back button)
   ═══════════════════════════════════════════════════════════ */

.trail {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  margin-top: 0.5rem;
  padding: 0.45rem 0.55rem;
  border-radius: 10px;
  background: linear-gradient(180deg, #fafbff 0%, #f5f7fb 100%);
  border: 1px solid #e2e8f0;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.6);
  flex-wrap: wrap;
}

.trail__back {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.3rem 0.65rem;
  font-size: 0.72rem;
  font-weight: 600;
  color: #334155;
  background: #fff;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.12s;
  flex-shrink: 0;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}

.trail__back:hover:not(:disabled) {
  background: #eff6ff;
  color: #1d4ed8;
  border-color: #93c5fd;
  transform: translateX(-1px);
}

.trail__back:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  background: #f8fafc;
}

.trail__back-icon {
  font-size: 0.9rem;
  line-height: 1;
}

.trail__crumbs {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  min-width: 0;
  flex-wrap: wrap;
}

.trail__crumb {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.25rem 0.55rem;
  font-size: 0.72rem;
  font-weight: 500;
  color: #64748b;
  background: transparent;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  max-width: 12rem;
  transition: all 0.12s;
}

.trail__crumb:hover {
  background: #e0e7ff;
  color: #4338ca;
}

.trail__crumb-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.trail__crumb-dot {
  display: inline-block;
  width: 0.45rem;
  height: 0.45rem;
  border-radius: 50%;
  flex-shrink: 0;
  background: #94a3b8;
}

.trail__crumb-dot--dataset { background: #3b82f6; }
.trail__crumb-dot--distribution { background: #8b5cf6; }
.trail__crumb-dot--dataelement { background: #10b981; }
.trail__crumb-dot--field { background: #f59e0b; }

.trail__crumb-dot--current {
  width: 0.55rem;
  height: 0.55rem;
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.15);
}

.trail__sep {
  color: #cbd5e1;
  font-weight: 600;
  font-size: 0.85rem;
  user-select: none;
}

.trail__current {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.7rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: #0f172a;
  background: #fff;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  max-width: 20rem;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
}

.trail__current-type {
  font-size: 0.6rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #64748b;
  padding: 0.1rem 0.3rem;
  background: #f1f5f9;
  border-radius: 4px;
}

.trail__current-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

/* ═══════════════════════════════════════════════════════════
   DRAWER
   ═══════════════════════════════════════════════════════════ */

.drawer {
  flex: 0 0 26rem;
  max-width: 32rem;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--dl-surface, #fff);
  border: 1px solid var(--dl-border, #e2e8f0);
  border-radius: 12px;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.06);
  overflow: hidden;
}

@media (max-width: 960px) {
  .drawer {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    width: 92vw;
    max-width: 26rem;
    border-radius: 0;
    z-index: 200;
    box-shadow: -4px 0 20px rgba(15, 23, 42, 0.12);
  }
}

.drawer__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.65rem 0.85rem;
  border-bottom: 1px solid var(--dl-border, #e2e8f0);
  background: var(--dl-surface-muted, #f8fafc);
  flex-shrink: 0;
}

.drawer__title {
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #64748b;
}

.drawer__close {
  padding: 0;
  width: 1.75rem;
  height: 1.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #fff;
  font-size: 1.1rem;
  font-weight: 600;
  color: #94a3b8;
  cursor: pointer;
  line-height: 1;
  transition: background 0.1s, color 0.1s;
}

.drawer__close:hover {
  background: #f1f5f9;
  color: #0f172a;
}

.drawer__body {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 0.75rem 0.85rem 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.drawer__body > :deep(*) {
  flex-shrink: 0;
}

.drawer-enter-active,
.drawer-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.drawer-enter-from,
.drawer-leave-to {
  opacity: 0;
  transform: translateX(1rem);
}
</style>

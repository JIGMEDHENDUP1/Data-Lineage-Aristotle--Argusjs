import { ref } from 'vue'
import type { EntityType } from '@/types/entity'
import type { LineageDirection } from '@/types/lineage'
import type { LineageDegreeParam } from '@/services/lineageApi'

/**
 * Singleton shared state for the current lineage exploration context.
 * Used by Lineage Explorer, Home, and Impact pages to stay in sync.
 *
 * Center starts empty — the user picks an entity from search results,
 * or the auto-select watcher in useLineageExplorerGraph picks the first one.
 */

const center = ref('')
const centerType = ref<EntityType>('DATASET')
const direction = ref<LineageDirection>('BOTH')
const degree = ref<LineageDegreeParam>('2')
const centerLabel = ref<string | null>(null)

export function useLineageContext() {
  return {
    center,
    centerType,
    direction,
    degree,
    centerLabel,
  }
}

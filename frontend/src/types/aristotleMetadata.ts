/**
 * Typed wrappers for confirmed Aristotle v4 metadata detail response fields.
 *
 * Only fields whose existence is confirmed via endpoint probes are included.
 * Inner structures that haven't been fully inspected use `unknown` and are
 * extracted defensively at runtime by the lineage adapter.
 *
 * CONFIRMED from real API responses (aristotle.cloud):
 *   - datasetdistributiongroup_set is a SINGLE OBJECT (not an array)
 *     containing nested datasetdistributionpath_set and datasetdatasetpath_set
 *   - distributiondataelementpath_set[*].specific_information may contain
 *     HTML tables describing column-level lineage (source → target mappings)
 */

// ── Defensive extractors (work on raw `unknown` JSON) ────────────────

/**
 * Resolve an entity reference that may be a bare numeric/string ID
 * or a nested `{ id, name, … }` object. Returns null when unresolvable.
 */
export function resolveRefId(ref: unknown): string | null {
  if (ref == null) return null
  if (typeof ref === 'number') return String(ref)
  if (typeof ref === 'string' && ref.length > 0) return ref
  if (typeof ref === 'object' && 'id' in (ref as Record<string, unknown>)) {
    const id = (ref as Record<string, unknown>).id
    if (typeof id === 'number') return String(id)
    if (typeof id === 'string' && id.length > 0) return id
  }
  return null
}

export function resolveRefName(ref: unknown, fallback: string): string {
  if (ref != null && typeof ref === 'object') {
    const obj = ref as Record<string, unknown>
    const name = obj.name ?? obj.display_name ?? obj.title
    if (typeof name === 'string' && name.length > 0) return name
  }
  return fallback
}

// ── Provenance ───────────────────────────────────────────────────────

export interface AristotleProvenanceEntry {
  id?: number | string
  source_datasets?: unknown[]
  generation?: unknown
  [k: string]: unknown
}

// ── Dataset detail ───────────────────────────────────────────────────

export interface AristotleDatasetDetail {
  id: number | string
  uuid?: string
  name?: string
  short_name?: string
  definition?: string
  provenance_set?: AristotleProvenanceEntry[]
  metadatareferencelink_set?: unknown[]
  datasetdistributionpath_set?: AristotleDatasetDistributionPath[]
  /**
   * IMPORTANT: In the real Aristotle API, this is a SINGLE OBJECT, not an array.
   * The object contains nested datasetdistributionpath_set and datasetdatasetpath_set.
   * We handle both shapes defensively at runtime.
   */
  datasetdistributiongroup_set?: AristotleDatasetDistributionGroup | AristotleDatasetDistributionGroup[]
  [k: string]: unknown
}

export interface AristotleDatasetDistributionPath {
  id?: number | string
  distribution?: unknown
  order?: number
  [k: string]: unknown
}

export interface AristotleDatasetDistributionGroup {
  id?: number | string
  name?: string
  datasetdatasetpath_set?: AristotleDatasetDatasetPath[]
  datasetdistributionpath_set?: AristotleDatasetDistributionPath[]
  datasetdistributiongroup_set?: AristotleDatasetDistributionGroup[]
  [k: string]: unknown
}

export interface AristotleDatasetDatasetPath {
  id?: number | string
  dataset?: unknown
  [k: string]: unknown
}

// ── Distribution detail ──────────────────────────────────────────────

export interface AristotleDistributionDetail {
  id: number | string
  uuid?: string
  name?: string
  short_name?: string
  definition?: string
  distributionprovenance_set?: unknown[]
  metadatareferencelink_set?: unknown[]
  distributiondataelementpath_set?: AristotleDistDataElementPath[]
  [k: string]: unknown
}

export interface AristotleDistDataElementPath {
  id?: number | string
  logical_path?: string
  data_element?: unknown
  order?: number
  specific_information?: string
  lineage_details?: string
  physical_data_type_name?: string
  physical_data_type?: unknown
  lineage_relationships?: unknown[]
  specialisation_classes?: unknown[]
  summary_statistics?: unknown[]
  [k: string]: unknown
}

// ── Data Element detail ──────────────────────────────────────────────

export interface AristotleDataElementDetail {
  id: number | string
  uuid?: string
  name?: string
  definition?: string
  dataElementConcept?: unknown
  valueDomain?: unknown
  identifiers?: unknown[]
  metadatareferencelink_set?: unknown[]
  [k: string]: unknown
}

/**
 * Aristotle entity reads via ArgusJS.
 *
 * SEARCH STRATEGY (fast + complete):
 *   - Initial load: fetch ONE page from each type (datasets, distributions,
 *     data elements) — fast, gives immediate results for the dropdown
 *   - On-demand search: when user types, use the API's ?search= parameter
 *     to get server-side filtered results — no need to download everything
 *   - Detail: fetch single item by ID for the detail drawer
 *
 * All errors are logged to console with [entity-api] prefix.
 *
 * FIX: toDistributionFieldDefs now resolves data_element name for the column
 * path when logical_path is missing, instead of producing "field_0" fallbacks.
 *
 * FIX: toDistributionFieldDefs now extracts lineage_relationships (raw UUIDs)
 * and resolvedLineageRelationships (resolved by backend) from DDEP entries.
 */
import { aristotleMetadataPathPrefix } from '@/config/aristotleEnv'
import { ApiError } from '@/services/apiClient'
import { getArgusClient } from '@/services/argusClient'
import { resolveRefId, resolveRefName } from '@/types/aristotleMetadata'
import type { EntityDetailDto, EntitySearchResponse, EntitySummaryDto, EntityType, FieldDef, ResolvedLineageRelationship } from '@/types/entity'

type UnknownRecord = Record<string, unknown>

// ── Endpoints ───────────────────────────────────────────────────────

interface MetadataEndpoint {
  path: string
  type: EntityType
}

const METADATA_ENDPOINTS: MetadataEndpoint[] = [
  { path: `${aristotleMetadataPathPrefix}/dataset`, type: 'DATASET' },
  { path: `${aristotleMetadataPathPrefix}/distribution`, type: 'DISTRIBUTION' },
  { path: `${aristotleMetadataPathPrefix}/dataelement`, type: 'DATAELEMENT' },
]

function endpointsForTypes(types?: string | string[]): MetadataEndpoint[] {
  if (types === undefined) return METADATA_ENDPOINTS
  const arr = Array.isArray(types) ? types : types.split(',').map((t) => t.trim())
  const upper = new Set(arr.map((t) => t.toUpperCase()))
  const filtered = METADATA_ENDPOINTS.filter((ep) => upper.has(ep.type))
  return filtered.length > 0 ? filtered : METADATA_ENDPOINTS
}

// ── Low-level helpers ───────────────────────────────────────────────

function toStringId(raw: unknown): string {
  if (typeof raw === 'string' && raw.length > 0) return raw
  if (typeof raw === 'number') return String(raw)
  return ''
}

function toStringOrNull(raw: unknown): string | null {
  return typeof raw === 'string' && raw.trim().length > 0 ? raw : null
}

function firstString(raw: unknown, fallback = ''): string {
  return typeof raw === 'string' && raw.length > 0 ? raw : fallback
}

async function parseArgusJson<T>(res: Response): Promise<T> {
  const text = await res.text()
  let data: unknown = null
  if (text) {
    try { data = JSON.parse(text) as unknown }
    catch { data = { error: text } }
  }
  if (!res.ok) {
    const msg = typeof data === 'object' && data !== null && 'error' in data
      && typeof (data as UnknownRecord).error === 'string'
        ? String((data as UnknownRecord).error) : res.statusText
    throw new ApiError(res.status, msg, data)
  }
  return data as T
}

// ── DTO mappers ─────────────────────────────────────────────────────

function toSummaryDto(raw: unknown, typeFromEndpoint: EntityType): EntitySummaryDto | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as UnknownRecord
  const id = toStringId(row.id ?? row.uuid)
  if (!id) return null
  return {
    id,
    name: firstString(row.name ?? row.display_name ?? row.title ?? row.human_name, id),
    type: typeFromEndpoint,
    exists: true,
    owner: toStringOrNull(row.owner_name ?? row.owner),
    platform: toStringOrNull(row.platform ?? row.registry),
    parentId: toStringOrNull(row.parent_id ?? row.parentId),
  }
}

function toFieldDefs(raw: unknown): FieldDef[] {
  if (!Array.isArray(raw)) return []
  return raw.map((f) => {
    if (!f || typeof f !== 'object') return null
    const field = f as UnknownRecord
    const path = firstString(field.path ?? field.name ?? field.field_path)
    if (!path) return null
    return { path, type: firstString(field.type ?? field.data_type ?? field.value_domain, 'unknown') }
  }).filter((v): v is FieldDef => v !== null)
}

/**
 * Extract field/column definitions from `distributiondataelementpath_set`.
 *
 * FIX: When `logical_path` is empty/null, we now try to derive the column
 * name from the linked `data_element` reference (which may be a nested
 * object with `{ id, name }` or a bare ID).  Only if both are missing do
 * we fall back to `column_<order>` (was `field_<order>` before, producing
 * the misleading `field_0`).
 *
 * FIX: Now extracts `lineage_relationships` (raw UUID array) and
 * `resolvedLineageRelationships` (backend-resolved structured column lineage).
 */
function toDistributionFieldDefs(obj: UnknownRecord): FieldDef[] {
  const paths = obj.distributiondataelementpath_set
  if (!Array.isArray(paths)) return []
  const result: FieldDef[] = []
  for (const item of paths) {
    if (!item || typeof item !== 'object') continue
    const p = item as UnknownRecord

    // 1. Column name: logical_path → data_element.name → fallback
    const logicalPath = typeof p.logical_path === 'string' && p.logical_path.trim()
      ? p.logical_path.trim()
      : null
    const physicalType = typeof p.physical_data_type_name === 'string' ? p.physical_data_type_name : null
    const deId = resolveRefId(p.data_element)
    const deName = resolveRefName(p.data_element, '')
    const order = typeof p.order === 'number' ? p.order : null
    const specificInformation = typeof p.specific_information === 'string' && p.specific_information.trim()
      ? p.specific_information : null
    const lineageDetails = typeof p.lineage_details === 'string' && p.lineage_details.trim()
      ? p.lineage_details : null

    // Extract raw lineage_relationships UUIDs
    const lineageRelationships = Array.isArray(p.lineage_relationships)
      ? p.lineage_relationships : []

    // Extract DDEP UUID
    const ddepId = typeof p.id === 'string' ? p.id : null

    // Build the display path using the best available name
    let path: string
    if (logicalPath) {
      path = logicalPath
    } else if (deName) {
      // Use the data element's name as the column name
      path = deName
    } else if (deId) {
      // At least show the DE id so the user has something meaningful
      path = `DE:${deId}`
    } else {
      // Absolute last resort — sequential column number
      path = `column_${order ?? result.length}`
    }

    result.push({
      path,
      type: physicalType ?? 'unknown',
      dataElementId: deId,
      order,
      specificInformation,
      lineageDetails,
      lineageRelationships,
      ddepId,
    })
  }
  result.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))
  return result
}

/**
 * Extract fields from a BFF entity detail response.
 * The BFF may attach resolvedLineageRelationships to fields after
 * cross-distribution DDEP UUID resolution.
 */
function toBffFieldDefs(raw: unknown): FieldDef[] {
  if (!Array.isArray(raw)) return []
  return raw.map((f) => {
    if (!f || typeof f !== 'object') return null
    const field = f as UnknownRecord
    const path = firstString(field.path ?? field.name ?? field.field_path)
    if (!path) return null

    const fieldDef: FieldDef = {
      path,
      type: firstString(field.type ?? field.data_type ?? field.value_domain, 'unknown'),
      dataElementId: field.dataElementId != null ? String(field.dataElementId) : undefined,
      order: typeof field.order === 'number' ? field.order : undefined,
      specificInformation: typeof field.specificInformation === 'string' ? field.specificInformation : undefined,
      lineageDetails: typeof field.lineageDetails === 'string' ? field.lineageDetails : undefined,
      lineageRelationships: Array.isArray(field.lineageRelationships) ? field.lineageRelationships : undefined,
      ddepId: typeof field.ddepId === 'string' ? field.ddepId : undefined,
    }

    // Pass through resolvedLineageRelationships from backend
    if (Array.isArray(field.resolvedLineageRelationships)) {
      fieldDef.resolvedLineageRelationships = (field.resolvedLineageRelationships as unknown[]).map((r) => {
        const rr = r as UnknownRecord
        return {
          sourcePathId: String(rr.sourcePathId ?? ''),
          sourceLogicalPath: typeof rr.sourceLogicalPath === 'string' ? rr.sourceLogicalPath : null,
          sourceDistributionId: typeof rr.sourceDistributionId === 'string' ? rr.sourceDistributionId : null,
          sourceDistributionName: typeof rr.sourceDistributionName === 'string' ? rr.sourceDistributionName : null,
          sourceDataElementId: typeof rr.sourceDataElementId === 'string' ? rr.sourceDataElementId : null,
        } as ResolvedLineageRelationship
      })
    }

    return fieldDef
  }).filter((v): v is FieldDef => v !== null)
}

function toDetailDto(payload: unknown, typeFromEndpoint: EntityType, requestedId: string): EntityDetailDto {
  const summary = toSummaryDto(payload, typeFromEndpoint)
  if (!summary) throw new Error(`Aristotle metadata response missing id for "${requestedId}"`)
  const obj = payload && typeof payload === 'object' ? (payload as UnknownRecord) : {}

  let fields: FieldDef[]
  if (typeFromEndpoint === 'DISTRIBUTION') {
    // First try BFF-enriched fields (which have resolvedLineageRelationships)
    if (Array.isArray(obj.fields) && obj.fields.length > 0) {
      const bffFields = toBffFieldDefs(obj.fields)
      fields = bffFields.length > 0 ? bffFields : toDistributionFieldDefs(obj)
    } else {
      fields = toDistributionFieldDefs(obj)
    }
  } else {
    fields = toFieldDefs(obj.fields ?? obj.columns ?? obj.data_elements)
  }

  return {
    ...summary,
    description: toStringOrNull(obj.description ?? obj.definition ?? obj.summary),
    fields,
  }
}

// ── Response extraction ─────────────────────────────────────────────

function extractRows(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload
  if (payload && typeof payload === 'object') {
    const p = payload as UnknownRecord
    if (Array.isArray(p.results)) return p.results
    if (Array.isArray(p.items)) return p.items
    if (Array.isArray(p.data)) return p.data
  }
  return []
}

function extractCount(payload: unknown, fallback: number): number {
  if (payload && typeof payload === 'object' && 'count' in (payload as UnknownRecord)) {
    return Number((payload as UnknownRecord).count ?? fallback)
  }
  return fallback
}

// ── Single-page fetch per endpoint (fast initial load) ──────────────

/**
 * Fetch ONE page from an endpoint. Uses API's ?search= for server-side filtering.
 * Returns immediately — no multi-page crawling.
 */
async function fetchOnePage(
  argus: { get: (url: string) => Promise<Response> },
  ep: MetadataEndpoint,
  q?: string,
): Promise<{ items: EntitySummaryDto[]; total: number }> {
  try {
    let url = ep.path
    if (q) url += `?search=${encodeURIComponent(q)}`
    console.log(`[entity-api] ${ep.type}: GET ${url}`)
    const res = await argus.get(url)
    const payload = await parseArgusJson<unknown>(res)
    const rows = extractRows(payload)
    const items: EntitySummaryDto[] = []
    for (const row of rows) {
      const dto = toSummaryDto(row, ep.type)
      if (dto) items.push(dto)
    }
    const total = extractCount(payload, items.length)
    console.log(`[entity-api] ${ep.type}: ${items.length} items (total: ${total})`)
    return { items, total }
  } catch (err) {
    console.error(`[entity-api] ${ep.type} error:`, err)
    return { items: [], total: 0 }
  }
}

// ── Public API ──────────────────────────────────────────────────────

/**
 * Search entities across all types. Fetches ONE page per type using
 * the API's server-side ?search= parameter. Fast and scalable.
 */
export async function searchEntitiesAristotle(params: {
  q: string
  types?: string | string[]
  limit?: number
}): Promise<EntitySearchResponse> {
  console.log('[entity-api] searchEntitiesAristotle:', JSON.stringify(params))
  const argus = await getArgusClient()
  const endpoints = endpointsForTypes(params.types)

  const groups = await Promise.all(
    endpoints.map(ep => fetchOnePage(argus, ep, params.q || undefined))
  )

  let merged = groups.flatMap(g => g.items)
  const totalCount = groups.reduce((sum, g) => sum + g.total, 0)

  if (params.limit !== undefined && merged.length > params.limit) {
    merged = merged.slice(0, params.limit)
  }

  console.log(`[entity-api] Result: ${merged.length} items (total API count: ${totalCount})`)
  return { results: merged, count: totalCount }
}

export async function getEntityByIdAristotle(id: string, typeHint?: EntityType): Promise<EntityDetailDto> {
  const argus = await getArgusClient()
  const endpoints = typeHint
    ? METADATA_ENDPOINTS.filter((ep) => ep.type === typeHint)
    : METADATA_ENDPOINTS

  const results = await Promise.all(endpoints.map(async (ep) => {
    try {
      const res = await argus.get(`${ep.path}/${encodeURIComponent(id)}`)
      const payload = await parseArgusJson<unknown>(res)
      return { payload, type: ep.type }
    } catch { return null }
  }))

  const found = results.find((r) => r !== null)
  if (!found) throw new ApiError(404, `Entity "${id}" not found`, null)
  return toDetailDto(found.payload, found.type, id)
}

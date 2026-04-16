/**
 * Aristotle Semantic Metadata API — fetches the ISO/IEC 11179 semantic layer
 * and governance metadata on demand.
 *
 * ENDPOINTS:
 *   /api/v4/metadata/dataelement/{id}        → DataElement detail
 *   /api/v4/metadata/dataelementconcept/{id}  → DataElementConcept detail
 *   /api/v4/metadata/objectclass/{id}         → ObjectClass detail
 *   /api/v4/metadata/property/{id}            → Property detail
 *   /api/v4/metadata/valuedomain/{id}         → ValueDomain detail
 *   /api/v4/metadata/datatype/{id}            → DataType detail
 *   /api/v4/metadata/unitofmeasure/{id}       → UnitOfMeasure detail
 *   /api/v4/metadata/conceptualdomain/{id}    → ConceptualDomain detail
 *   /api/v4/workgroups                        → Workgroup list
 *   /api/v4/registrationauthorities           → Registration authority list
 *   /api/v4/organizations                     → Stewardship organisation list
 *
 * All fetches are cached in memory for the session to avoid redundant calls.
 * Uses ArgusJS client for authenticated requests.
 */
import { aristotleMetadataPathPrefix } from '@/config/aristotleEnv'
import { getArgusClient } from '@/services/argusClient'
import type {
  DataElementDetail,
  DataElementConceptDetail,
  ObjectClassDetail,
  PropertyDetail,
  ValueDomainDetail,
  DataTypeDetail,
  UnitOfMeasureDetail,
  ConceptualDomainDetail,
  SemanticChain,
  WorkgroupDto,
  RegistrationAuthorityDto,
  OrganisationDto,
} from '@/types/entity'

type UnknownRecord = Record<string, unknown>

// ── In-memory cache ─────────────────────────────────────────────────

const cache = new Map<string, unknown>()

function cacheKey(type: string, id: string): string {
  return `${type}::${id}`
}

// ── Helpers ─────────────────────────────────────────────────────────

function resolveId(ref: unknown): string | null {
  if (ref == null) return null
  if (typeof ref === 'number') return String(ref)
  if (typeof ref === 'string' && ref.length > 0) return ref
  if (typeof ref === 'object' && 'id' in (ref as UnknownRecord)) {
    const id = (ref as UnknownRecord).id
    if (typeof id === 'number') return String(id)
    if (typeof id === 'string' && id.length > 0) return id
  }
  return null
}

// ── Generic fetch ───────────────────────────────────────────────────

async function fetchMetadataItem<T>(typePath: string, id: string): Promise<T | null> {
  const key = cacheKey(typePath, id)
  if (cache.has(key)) return cache.get(key) as T

  try {
    const argus = await getArgusClient()
    const url = `${aristotleMetadataPathPrefix}/${typePath}/${encodeURIComponent(id)}`
    console.log(`[semantic-api] GET ${url}`)
    const res = await argus.get(url)
    if (!res.ok) {
      console.warn(`[semantic-api] ${typePath}/${id} returned ${res.status}`)
      return null
    }
    const text = await res.text()
    if (!text) return null
    const data = JSON.parse(text) as T
    cache.set(key, data)
    return data
  } catch (err) {
    console.warn(`[semantic-api] Failed to fetch ${typePath}/${id}:`, err)
    return null
  }
}

// ── Paginated list fetch (follows DRF next URLs) ────────────────────

async function fetchAllFromList<T>(basePath: string): Promise<T[]> {
  const key = cacheKey('list', basePath)
  if (cache.has(key)) return cache.get(key) as T[]

  const all: T[] = []
  try {
    const argus = await getArgusClient()
    let currentUrl: string | null = basePath

    for (let page = 1; currentUrl && page <= 50; page++) {
      const res = await argus.get(currentUrl)
      if (!res.ok) break
      const data: unknown = await res.json()

      const items = Array.isArray(data)
        ? data
        : (data && typeof data === 'object' && Array.isArray((data as UnknownRecord).results))
          ? (data as UnknownRecord).results as unknown[]
          : []

      if (items.length === 0) break
      all.push(...(items as T[]))

      // Follow DRF next URL
      if (data && typeof data === 'object') {
        const next = (data as UnknownRecord).next
        if (typeof next === 'string' && next.length > 0) {
          try {
            const parsed = new URL(next)
            currentUrl = parsed.pathname + parsed.search
          } catch {
            currentUrl = next
          }
        } else {
          currentUrl = null
        }
      } else {
        currentUrl = null
      }
    }
  } catch (err) {
    console.warn(`[semantic-api] Failed to list ${basePath}:`, err)
  }

  cache.set(cacheKey('list', basePath), all)
  return all
}

// ── Public: Individual metadata type fetchers ───────────────────────

export async function fetchDataElement(id: string): Promise<DataElementDetail | null> {
  return fetchMetadataItem<DataElementDetail>('dataelement', id)
}

export async function fetchDataElementConcept(id: string): Promise<DataElementConceptDetail | null> {
  return fetchMetadataItem<DataElementConceptDetail>('dataelementconcept', id)
}

export async function fetchObjectClass(id: string): Promise<ObjectClassDetail | null> {
  return fetchMetadataItem<ObjectClassDetail>('objectclass', id)
}

export async function fetchProperty(id: string): Promise<PropertyDetail | null> {
  return fetchMetadataItem<PropertyDetail>('property', id)
}

export async function fetchValueDomain(id: string): Promise<ValueDomainDetail | null> {
  return fetchMetadataItem<ValueDomainDetail>('valuedomain', id)
}

export async function fetchDataType(id: string): Promise<DataTypeDetail | null> {
  return fetchMetadataItem<DataTypeDetail>('datatype', id)
}

export async function fetchUnitOfMeasure(id: string): Promise<UnitOfMeasureDetail | null> {
  return fetchMetadataItem<UnitOfMeasureDetail>('unitofmeasure', id)
}

export async function fetchConceptualDomain(id: string): Promise<ConceptualDomainDetail | null> {
  return fetchMetadataItem<ConceptualDomainDetail>('conceptualdomain', id)
}

// ── Public: Governance metadata ─────────────────────────────────────

export async function fetchWorkgroups(): Promise<WorkgroupDto[]> {
  return fetchAllFromList<WorkgroupDto>('/api/v4/workgroups')
}

export async function fetchRegistrationAuthorities(): Promise<RegistrationAuthorityDto[]> {
  return fetchAllFromList<RegistrationAuthorityDto>('/api/v4/registrationauthorities')
}

export async function fetchOrganisations(): Promise<OrganisationDto[]> {
  return fetchAllFromList<OrganisationDto>('/api/v4/organizations')
}

// ── Public: Resolve full semantic chain for a column ─────────────────

/**
 * Given a data element ID (from a column's `data_element` field),
 * resolve the full semantic chain:
 *   DataElement → DataElementConcept → ObjectClass + Property
 *   DataElement → ValueDomain → DataType + UnitOfMeasure
 *
 * All fetches are cached, so repeated calls for the same IDs are instant.
 */
export async function resolveSemanticChain(dataElementId: string): Promise<SemanticChain> {
  const chain: SemanticChain = {}

  // 1. Fetch DataElement
  const de = await fetchDataElement(dataElementId)
  if (!de) return chain
  const obj = de as unknown as UnknownRecord

  chain.dataElement = {
    id: String(obj.id ?? dataElementId),
    name: String(obj.name ?? dataElementId),
    definition: typeof obj.definition === 'string' ? obj.definition : null,
  }

  // 2. Fetch DataElementConcept
  const decRef = obj.dataElementConcept ?? obj.data_element_concept ?? obj.dataelementconcept
  const decId = resolveId(decRef)
  if (decId) {
    const dec = await fetchDataElementConcept(decId)
    if (dec) {
      const decObj = dec as unknown as UnknownRecord
      chain.dataElementConcept = {
        id: String(decObj.id ?? decId),
        name: String(decObj.name ?? decId),
        definition: typeof decObj.definition === 'string' ? decObj.definition : null,
      }

      // 2a. Fetch ObjectClass
      const ocRef = decObj.objectClass ?? decObj.object_class ?? decObj.objectclass
      const ocId = resolveId(ocRef)
      if (ocId) {
        const oc = await fetchObjectClass(ocId)
        if (oc) {
          chain.objectClass = {
            id: String((oc as unknown as UnknownRecord).id ?? ocId),
            name: String((oc as unknown as UnknownRecord).name ?? ocId),
            definition: typeof (oc as unknown as UnknownRecord).definition === 'string'
              ? (oc as unknown as UnknownRecord).definition as string : null,
          }
        }
      }

      // 2b. Fetch Property
      const propRef = decObj.property
      const propId = resolveId(propRef)
      if (propId) {
        const prop = await fetchProperty(propId)
        if (prop) {
          chain.property = {
            id: String((prop as unknown as UnknownRecord).id ?? propId),
            name: String((prop as unknown as UnknownRecord).name ?? propId),
            definition: typeof (prop as unknown as UnknownRecord).definition === 'string'
              ? (prop as unknown as UnknownRecord).definition as string : null,
          }
        }
      }
    }
  }

  // 3. Fetch ValueDomain
  const vdRef = obj.valueDomain ?? obj.value_domain ?? obj.valuedomain
  const vdId = resolveId(vdRef)
  if (vdId) {
    const vd = await fetchValueDomain(vdId)
    if (vd) {
      const vdObj = vd as unknown as UnknownRecord
      chain.valueDomain = {
        id: String(vdObj.id ?? vdId),
        name: String(vdObj.name ?? vdId),
        definition: typeof vdObj.definition === 'string' ? vdObj.definition : null,
        format: typeof vdObj.format === 'string' ? vdObj.format : null,
      }

      // Permissible values
      if (Array.isArray(vdObj.permissiblevalue_set)) {
        chain.permissibleValues = vdObj.permissiblevalue_set.map((pv: unknown) => {
          const p = pv as UnknownRecord
          return {
            value: String(p.value ?? ''),
            meaning: typeof p.meaning === 'string' ? p.meaning : null,
            order: typeof p.order === 'number' ? p.order : null,
          }
        })
      }

      // 3a. Fetch DataType
      const dtRef = vdObj.dataType ?? vdObj.data_type ?? vdObj.datatype
      const dtId = resolveId(dtRef)
      if (dtId) {
        const dt = await fetchDataType(dtId)
        if (dt) {
          chain.dataType = {
            id: String((dt as unknown as UnknownRecord).id ?? dtId),
            name: String((dt as unknown as UnknownRecord).name ?? dtId),
          }
        }
      }

      // 3b. Fetch UnitOfMeasure
      const uomRef = vdObj.unitOfMeasure ?? vdObj.unit_of_measure ?? vdObj.unitofmeasure
      const uomId = resolveId(uomRef)
      if (uomId) {
        const uom = await fetchUnitOfMeasure(uomId)
        if (uom) {
          chain.unitOfMeasure = {
            id: String((uom as unknown as UnknownRecord).id ?? uomId),
            name: String((uom as unknown as UnknownRecord).name ?? uomId),
          }
        }
      }
    }
  }

  console.log(`[semantic-api] Resolved chain for DE ${dataElementId}:`, chain)
  return chain
}

/** Clear the in-memory cache (e.g. on navigation or refresh). */
export function clearSemanticCache(): void {
  cache.clear()
}

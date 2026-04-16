import { getLineageMetadataPort } from '../lineage/registry.js'

/**
 * @param {string} q
 * @param {string[]} [types]
 * @param {number} [limit]
 */
export function searchEntities(q, types, limit = 25) {
  const metadata = getLineageMetadataPort()
  const needle = (q ?? '').trim().toLowerCase()
  const typeSet =
    types && types.length > 0 ? new Set(types.map((t) => t.toUpperCase())) : null

  let list = metadata.listAllEntities()
  if (typeSet) {
    list = list.filter((e) => typeSet.has(e.type))
  }
  if (needle) {
    list = list.filter(
      (e) =>
        e.name.toLowerCase().includes(needle) ||
        e.id.toLowerCase().includes(needle) ||
        (e.description && e.description.toLowerCase().includes(needle))
    )
  }

  return list.slice(0, Math.min(limit, 100)).map(toEntitySummaryDto)
}

/**
 * @param {string} id
 */
export function getEntityById(id) {
  const row = getLineageMetadataPort().getEntitiesById().get(id)
  if (!row) {
    return null
  }
  return toEntityDetailDto(row)
}

function toEntitySummaryDto(e) {
  return {
    id: e.id,
    type: e.type,
    name: e.name,
    exists: e.exists,
    owner: e.owner ?? null,
    platform: e.platform ?? null,
    parentId: e.parentId ?? null,
  }
}

function toEntityDetailDto(e) {
  return {
    id: e.id,
    type: e.type,
    name: e.name,
    exists: e.exists,
    owner: e.owner ?? null,
    platform: e.platform ?? null,
    description: e.description ?? null,
    parentId: e.parentId ?? null,
    fields: e.fields ?? [],
  }
}

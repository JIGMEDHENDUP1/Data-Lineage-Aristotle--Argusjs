import { getLineageMetadataPort } from '../lineage/registry.js'

/**
 * @param {object} opts
 * @param {string} opts.center
 * @param {'UPSTREAM' | 'DOWNSTREAM'} opts.direction
 * @param {number} opts.degree
 * @param {'exact' | 'fast'} opts.mode
 * @param {number} opts.page
 * @param {number} opts.pageSize
 */
export function getImpactAnalysis(opts) {
  const { center, direction, degree, mode, page, pageSize } = opts
  const metadata = getLineageMetadataPort()
  const edges = metadata.getDatasetEdges()
  const entitiesById = metadata.getEntitiesById()

  const { hops, parent } =
    direction === 'UPSTREAM'
      ? upstreamBfs(edges, center, degree)
      : downstreamBfs(edges, center, degree)

  const rows = []
  for (const [nodeId, hop] of hops) {
    if (nodeId === center) continue
    const entity = entitiesById.get(nodeId)
    rows.push({
      entity: entity ? summarizeEntity(entity) : placeholderEntity(nodeId, mode),
      hop,
      pathSummary: buildPathSummary(nodeId, center, parent, entitiesById),
    })
  }

  rows.sort((a, b) => a.hop - b.hop || a.entity.name.localeCompare(b.entity.name))

  const total = rows.length
  const start = (page - 1) * pageSize
  const pageRows = rows.slice(start, start + pageSize)

  return {
    center,
    direction,
    degree,
    mode,
    total,
    page,
    pageSize,
    rows: pageRows,
    warnings:
      mode === 'fast'
        ? [
            {
              code: 'FAST_MODE',
              message:
                'Mock fast mode may include unresolved placeholders (ghost entities).',
            },
          ]
        : [],
  }
}

function upstreamBfs(edges, center, maxHop) {
  const hops = new Map([[center, 0]])
  const parent = new Map()
  let frontier = new Set([center])
  for (let h = 0; h < maxHop; h++) {
    const next = new Set()
    for (const e of edges) {
      if (frontier.has(e.to) && !hops.has(e.from)) {
        hops.set(e.from, h + 1)
        parent.set(e.from, e.to)
        next.add(e.from)
      }
    }
    frontier = next
    if (next.size === 0) break
  }
  return { hops, parent }
}

function downstreamBfs(edges, center, maxHop) {
  const hops = new Map([[center, 0]])
  const parent = new Map()
  let frontier = new Set([center])
  for (let h = 0; h < maxHop; h++) {
    const next = new Set()
    for (const e of edges) {
      if (frontier.has(e.from) && !hops.has(e.to)) {
        hops.set(e.to, h + 1)
        parent.set(e.to, e.from)
        next.add(e.to)
      }
    }
    frontier = next
    if (next.size === 0) break
  }
  return { hops, parent }
}

function buildPathSummary(nodeId, center, parent, entitiesById) {
  const chain = [nodeId]
  let cur = nodeId
  const guard = 20
  for (let i = 0; i < guard; i++) {
    if (cur === center) break
    const p = parent.get(cur)
    if (!p) break
    chain.push(p)
    cur = p
  }
  return chain
    .map((id) => entitiesById.get(id)?.name ?? id)
    .join(' → ')
}

function summarizeEntity(e) {
  return {
    id: e.id,
    type: e.type,
    name: e.name,
    exists: e.exists,
    owner: e.owner ?? null,
    platform: e.platform ?? null,
  }
}

function placeholderEntity(id, mode) {
  return {
    id,
    type: 'DATASET',
    name: mode === 'fast' ? 'Unresolved reference' : 'Unknown dataset',
    exists: false,
    owner: null,
    platform: null,
  }
}

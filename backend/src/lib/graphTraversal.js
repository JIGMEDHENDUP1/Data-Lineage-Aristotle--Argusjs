/**
 * Undirected adjacency helpers for lineage hops (dataset IDs as nodes).
 * Edge direction: data flows from `from` (upstream) to `to` (downstream).
 */

/**
 * @param {Array<{ from: string, to: string }>} edges
 * @returns {Map<string, Set<string>>}
 */
export function buildUndirectedAdjacency(edges) {
  const adj = new Map()
  const add = (a, b) => {
    if (!adj.has(a)) adj.set(a, new Set())
    if (!adj.has(b)) adj.set(b, new Set())
    adj.get(a).add(b)
    adj.get(b).add(a)
  }
  for (const e of edges) {
    add(e.from, e.to)
  }
  return adj
}

/**
 * @param {Map<string, Set<string>>} adj
 * @param {string} start
 * @param {number} maxDegree
 * @param {Set<string>} [visitedLimit] — optional cap on distinct nodes (fanout guard)
 * @returns {Map<string, number>} nodeId -> hop distance from start
 */
export function bfsDistances(adj, start, maxDegree, visitedLimit = 500) {
  const dist = new Map([[start, 0]])
  const queue = [start]
  let qi = 0
  while (qi < queue.length && dist.size < visitedLimit) {
    const u = queue[qi++]
    const d = dist.get(u)
    if (d >= maxDegree) continue
    const nbrs = adj.get(u)
    if (!nbrs) continue
    for (const v of nbrs) {
      if (!dist.has(v)) {
        dist.set(v, d + 1)
        queue.push(v)
      }
    }
  }
  return dist
}

/**
 * @param {'UPSTREAM' | 'DOWNSTREAM' | 'BOTH'} direction
 * @param {Array<{ from: string, to: string }>} edges
 * @param {string} center
 * @param {number} degree
 */
export function collectDirectedSubgraph(direction, edges, center, degree) {
  const nodeSet = new Set([center])
  const edgeList = []

  const upstreamStep = new Map()
  const downstreamStep = new Map()

  let frontierUp =
    direction === 'DOWNSTREAM' ? new Set() : new Set([center])
  let frontierDown =
    direction === 'UPSTREAM' ? new Set() : new Set([center])

  for (let hop = 0; hop < degree; hop++) {
    const nextUp = new Set()
    const nextDown = new Set()

    for (const e of edges) {
      if (direction === 'UPSTREAM' || direction === 'BOTH') {
        for (const n of frontierUp) {
          if (e.to === n) {
            upstreamStep.set(e.from, hop + 1)
            nodeSet.add(e.from)
            nextUp.add(e.from)
            edgeList.push(e)
          }
        }
      }
      if (direction === 'DOWNSTREAM' || direction === 'BOTH') {
        for (const n of frontierDown) {
          if (e.from === n) {
            downstreamStep.set(e.to, hop + 1)
            nodeSet.add(e.to)
            nextDown.add(e.to)
            edgeList.push(e)
          }
        }
      }
    }

    frontierUp = nextUp
    frontierDown = nextDown
    if (frontierUp.size === 0 && frontierDown.size === 0) break
  }

  const dedupe = new Map()
  for (const e of edgeList) {
    dedupe.set(e.id, e)
  }

  return {
    nodeIds: nodeSet,
    edges: [...dedupe.values()],
    upstreamStep,
    downstreamStep,
  }
}

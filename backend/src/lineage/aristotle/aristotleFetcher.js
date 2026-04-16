/**
 * Low-level HTTP fetcher for the local Aristotle v4 API.
 * Handles pagination, authentication, and error handling.
 *
 * All endpoints target the local instance configured in env.aristotleApiBaseUrl.
 */
import { env } from '../../config/env.js'

/**
 * @param {string} path — relative path appended to aristotleApiBaseUrl (e.g. `/metadata/dataset`)
 * @param {Record<string, string>} [query]
 * @returns {Promise<unknown>}
 */
export async function aristotleFetch(path, query = {}) {
  const base = env.aristotleApiBaseUrl.replace(/\/$/, '')
  const cleanPath = path.startsWith('/') ? path : `/${path}`
  const fullUrl = `${base}${cleanPath}`
  const url = new URL(fullUrl)
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
  }

  const headers = { Accept: 'application/json' }
  if (env.aristotleApiToken) {
    headers['Authorization'] = `Token ${env.aristotleApiToken}`
  }

  const res = await fetch(url.toString(), { headers })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Aristotle API ${res.status}: ${url.pathname} — ${text.slice(0, 200)}`)
  }
  return res.json()
}

/**
 * Fetch a single entity detail by type and ID.
 * @param {string} typePath  — e.g. 'dataset', 'distribution', 'dataelement'
 * @param {string} id
 * @returns {Promise<Record<string, unknown> | null>}
 */
export async function fetchAristotleDetail(typePath, id) {
  try {
    const data = await aristotleFetch(`/metadata/${typePath}/${id}`)
    return data && typeof data === 'object' ? /** @type {Record<string, unknown>} */ (data) : null
  } catch (err) {
    console.warn(`[aristotle] Failed to fetch ${typePath}/${id}:`, err.message)
    return null
  }
}

/**
 * Paginate through ALL entities of a given type.
 * Follows DRF `next` URLs. Returns array of raw objects.
 * @param {string} typePath — e.g. 'dataset', 'distribution'
 * @param {number} [maxPages=100]
 * @returns {Promise<Array<Record<string, unknown>>>}
 */
export async function fetchAllAristotleListing(typePath, maxPages = 100) {
  const all = []
  // First page uses relative path via aristotleFetch; subsequent pages use absolute next URLs directly
  let isFirstPage = true
  let nextAbsoluteUrl = null

  for (let page = 1; page <= maxPages; page++) {
    try {
      let data
      if (isFirstPage) {
        data = await aristotleFetch(`/metadata/${typePath}`)
        isFirstPage = false
      } else if (nextAbsoluteUrl) {
        // DRF next URLs are absolute — fetch directly
        const headers = { Accept: 'application/json' }
        if (env.aristotleApiToken) {
          headers['Authorization'] = `Token ${env.aristotleApiToken}`
        }
        const res = await fetch(nextAbsoluteUrl, { headers })
        if (!res.ok) break
        data = await res.json()
      } else {
        break
      }

      const items = extractResults(data)
      if (items.length === 0) break
      all.push(...items)

      // Follow DRF next URL (absolute)
      if (data && typeof data === 'object' && typeof data.next === 'string' && data.next) {
        nextAbsoluteUrl = data.next
      } else {
        break
      }
    } catch (err) {
      console.error(`[aristotle] Error listing ${typePath} page ${page}:`, err.message)
      break
    }
  }

  console.log(`[aristotle] Listed ${typePath}: ${all.length} items`)
  return all
}

/**
 * Extract results array from a DRF paginated or plain response.
 * @param {unknown} data
 * @returns {Array<Record<string, unknown>>}
 */
function extractResults(data) {
  if (Array.isArray(data)) return data.filter(Boolean)
  if (data && typeof data === 'object') {
    if (Array.isArray(data.results)) return data.results.filter(Boolean)
    if (Array.isArray(data.items)) return data.items.filter(Boolean)
  }
  return []
}

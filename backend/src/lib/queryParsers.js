import { HttpError } from './httpError.js'

/** @param {string | undefined} raw */
export function parseDirection(raw, { allowBoth = true } = {}) {
  const v = (raw ?? 'BOTH').toUpperCase()
  if (v === 'UPSTREAM' || v === 'DOWNSTREAM' || (allowBoth && v === 'BOTH')) {
    return v
  }
  throw new HttpError(
    400,
    'Invalid direction; use UPSTREAM, DOWNSTREAM' + (allowBoth ? ', or BOTH' : '')
  )
}

/** @param {string | undefined} raw */
export function parseImpactDirection(raw) {
  return parseDirection(raw, { allowBoth: false })
}

/** @param {string | undefined} raw */
export function parseDegree(raw) {
  const v = (raw ?? '1').toUpperCase()
  if (v === '1') return 1
  if (v === '2') return 2
  if (v === '3' || v === '3PLUS') return 3
  throw new HttpError(400, 'Invalid degree; use 1, 2, or 3PLUS')
}

/** @param {string | undefined} raw */
export function parseLayer(raw) {
  const v = (raw ?? 'DATASET').toUpperCase()
  if (v === 'DATASET' || v === 'DISTRIBUTION') return v
  throw new HttpError(400, 'Invalid layer; use DATASET or DISTRIBUTION')
}

/** @param {string | undefined} raw */
export function parseLimit(raw, fallback = 50) {
  const n = raw === undefined ? fallback : Number(raw)
  if (!Number.isFinite(n) || n < 1) return fallback
  return Math.min(Math.floor(n), 200)
}

/** @param {string | import('express').Request['query']} typesParam */
export function parseTypes(typesParam) {
  if (typesParam === undefined || typesParam === '') return undefined
  if (Array.isArray(typesParam)) {
    return typesParam.map(String)
  }
  return String(typesParam)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

/** @param {string | undefined} raw */
export function parseMode(raw) {
  const v = (raw ?? 'exact').toLowerCase()
  if (v === 'exact' || v === 'fast') return v
  throw new HttpError(400, 'Invalid mode; use exact or fast')
}

/** @param {string | undefined} raw */
export function parsePage(raw) {
  const n = raw === undefined ? 1 : Number(raw)
  if (!Number.isFinite(n) || n < 1) return 1
  return Math.floor(n)
}

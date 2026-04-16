import { HttpError } from '../lib/httpError.js'
import { parseLimit, parseTypes } from '../lib/queryParsers.js'
import { getEntityById, searchEntities } from '../services/entityService.js'

export function getSearch(req, res, next) {
  try {
    // Accept empty / missing q — returns all entities (filtered by types / limit).
    // Previously this threw 400 for empty q, which broke the initial dropdown load.
    const q = typeof req.query.q === 'string' ? req.query.q : ''
    const types = parseTypes(req.query.types)
    const limit = parseLimit(req.query.limit, 25)
    const results = searchEntities(String(q), types, limit)
    res.json({ results, count: results.length })
  } catch (err) {
    next(err)
  }
}

export function getById(req, res, next) {
  try {
    const { id } = req.params
    const entity = getEntityById(id)
    if (!entity) {
      throw new HttpError(404, `Unknown entity id: ${id}`)
    }
    res.json(entity)
  } catch (err) {
    next(err)
  }
}

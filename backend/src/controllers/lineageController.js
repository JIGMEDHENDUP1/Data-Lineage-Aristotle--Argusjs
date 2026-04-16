import { HttpError } from '../lib/httpError.js'
import {
  parseDegree,
  parseDirection,
  parseImpactDirection,
  parseLayer,
  parseLimit,
  parseMode,
  parsePage,
} from '../lib/queryParsers.js'
import { getColumnLineageGraph } from '../services/columnLineageService.js'
import { getDistributionColumnLineage } from '../services/columnLineageDetailService.js'
import { getImpactAnalysis } from '../services/impactService.js'
import { applyLineageEdgeOperations } from '../services/lineageEdgeService.js'
import { getLineageGraph } from '../services/lineageGraphService.js'
import { getLineageMetadataPort } from '../lineage/registry.js'

export function getGraph(req, res, next) {
  try {
    const center = req.query.center
    if (!center || typeof center !== 'string') {
      throw new HttpError(400, 'Query parameter "center" is required')
    }
    const direction = parseDirection(req.query.direction)
    const degree = parseDegree(req.query.degree)
    const layer = parseLayer(req.query.layer)

    const entitiesById = getLineageMetadataPort().getEntitiesById()
    if (!entitiesById.has(center)) {
      throw new HttpError(404, `Unknown entity id: ${center}`)
    }

    const payload = getLineageGraph({
      center,
      direction,
      degree,
      layer,
    })
    res.json(payload)
  } catch (err) {
    next(err)
  }
}

export function getImpact(req, res, next) {
  try {
    const center = req.query.center
    if (!center || typeof center !== 'string') {
      throw new HttpError(400, 'Query parameter "center" is required')
    }
    const direction = parseImpactDirection(req.query.direction)
    const degree = parseDegree(req.query.degree)
    const mode = parseMode(req.query.mode)
    const page = parsePage(req.query.page)
    const pageSize = parseLimit(req.query.pageSize, 50)

    const entitiesById = getLineageMetadataPort().getEntitiesById()
    if (!entitiesById.has(center)) {
      throw new HttpError(404, `Unknown entity id: ${center}`)
    }

    const payload = getImpactAnalysis({
      center,
      direction,
      degree,
      mode,
      page,
      pageSize,
    })
    res.json(payload)
  } catch (err) {
    next(err)
  }
}

export function getColumn(req, res, next) {
  try {
    const datasetId = req.query.dataset
    const fieldPath = req.query.fieldPath
    if (!datasetId || typeof datasetId !== 'string') {
      throw new HttpError(400, 'Query parameter "dataset" (dataset id) is required')
    }
    if (!fieldPath || typeof fieldPath !== 'string') {
      throw new HttpError(400, 'Query parameter "fieldPath" is required')
    }
    const direction = parseDirection(req.query.direction)
    const degree = parseDegree(req.query.degree)

    const entitiesById = getLineageMetadataPort().getEntitiesById()
    const ds = entitiesById.get(datasetId)
    if (!ds || (ds.type !== 'DATASET' && ds.type !== 'DISTRIBUTION')) {
      throw new HttpError(404, `Unknown dataset/distribution id: ${datasetId}`)
    }
    const hasField = (ds.fields ?? []).some((f) => f.path === fieldPath)
    if (!hasField) {
      throw new HttpError(404, `Unknown field "${fieldPath}" on entity ${datasetId}`)
    }

    const payload = getColumnLineageGraph({
      datasetId,
      fieldPath,
      direction,
      degree,
    })
    res.json(payload)
  } catch (err) {
    next(err)
  }
}

/**
 * GET /lineage/column-detail?distributionId=<id>&includeInferred=true
 */
export function getColumnDetail(req, res, next) {
  try {
    const distributionId = req.query.distributionId
    if (!distributionId || typeof distributionId !== 'string') {
      throw new HttpError(400, 'Query parameter "distributionId" is required')
    }

    const entitiesById = getLineageMetadataPort().getEntitiesById()
    const entity = entitiesById.get(distributionId)
    if (!entity || entity.type !== 'DISTRIBUTION') {
      throw new HttpError(404, `Unknown distribution id: ${distributionId}`)
    }

    const includeInferred = req.query.includeInferred !== 'false'

    const payload = getDistributionColumnLineage({
      distributionId,
      includeInferred,
    })

    res.json(payload)
  } catch (err) {
    next(err)
  }
}

export async function postEdges(req, res, next) {
  try {
    const actor =
      (req.headers['x-lineage-user'] && String(req.headers['x-lineage-user'])) ||
      'lineage-user'
    const payload = await applyLineageEdgeOperations(req.body ?? {}, actor)
    res.status(200).json({ ok: true, ...payload })
  } catch (err) {
    next(err)
  }
}

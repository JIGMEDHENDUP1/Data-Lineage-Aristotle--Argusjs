import { Router } from 'express'
import {
  getColumn,
  getColumnDetail,
  getGraph,
  getImpact,
  postEdges,
} from '../../../controllers/lineageController.js'

export const lineageRouter = Router()

lineageRouter.get('/graph', getGraph)
lineageRouter.get('/impact', getImpact)
lineageRouter.get('/column', getColumn)
lineageRouter.get('/column-detail', getColumnDetail)
lineageRouter.post('/edges', postEdges)

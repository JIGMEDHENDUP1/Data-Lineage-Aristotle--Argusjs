import { Router } from 'express'
import { getById, getSearch } from '../../../controllers/entityController.js'

export const entitiesRouter = Router()

entitiesRouter.get('/search', getSearch)
entitiesRouter.get('/:id', getById)

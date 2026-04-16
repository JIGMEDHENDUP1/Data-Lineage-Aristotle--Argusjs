import { Router } from 'express'
import { entitiesRouter } from './entities.routes.js'
import { lineageRouter } from './lineage.routes.js'

export const apiV1Router = Router()

apiV1Router.use('/lineage', lineageRouter)
apiV1Router.use('/entities', entitiesRouter)

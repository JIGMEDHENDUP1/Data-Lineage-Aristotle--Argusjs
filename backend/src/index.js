import { createApp } from './app.js'
import { env } from './config/env.js'
import { initializeLineagePorts } from './lineage/registry.js'

const app = createApp()

async function start() {
  // Initialize the lineage provider (async load for Aristotle)
  try {
    await initializeLineagePorts()
  } catch (err) {
    console.error('[startup] Failed to initialize lineage provider:', err.message)
    if (env.lineageProvider === 'aristotle') {
      console.error('[startup] Aristotle API may not be reachable at:', env.aristotleApiBaseUrl)
    }
  }

  app.listen(env.port, () => {
    console.log(`API listening on http://localhost:${env.port} (provider: ${env.lineageProvider})`)
  })
}

start()

import express from 'express'
import cors from 'cors'
import path from 'node:path'
import fs from 'node:fs'
import { HttpError } from './lib/httpError.js'
import { router } from './routes/index.js'
import { env } from './config/env.js'
import { getLineagePorts } from './lineage/registry.js'

export function createApp() {
  const app = express()

  app.use(cors())
  app.use(express.json())

  // Live-refresh middleware: re-fetch from Aristotle before each API request.
  app.use('/api', async (_req, _res, next) => {
    try {
      const ports = getLineagePorts()
      if (typeof ports.refresh === 'function') {
        await ports.refresh()
      }
    } catch (err) {
      console.error('[middleware] Aristotle refresh failed:', err.message)
    }
    next()
  })

  app.use(router)

  // ── Optional single-origin SPA hosting ───────────────────────────────
  //
  // When FRONTEND_DIST_DIR is set (production Argus deployment), serve the
  // built Vue SPA from this process so the whole app lives on one origin —
  // which is what Aristotle expects of an Argus app. Dev leaves this empty
  // and relies on the Vite proxy to shuttle /api and /health to port 3000.
  const resolvedStaticRoot = resolveStaticRoot(env.staticRoot)
  if (resolvedStaticRoot) {
    console.log('[static] Serving SPA from %s', resolvedStaticRoot)

    // Aristotle fetches the manifest at /aristotle-manifest.json. Serve it
    // explicitly with the correct content type — Aristotle hosts read this
    // file to discover name/scope/width/image for the Apps UI.
    app.get('/aristotle-manifest.json', (_req, res) => {
      const manifestPath = path.join(resolvedStaticRoot, 'aristotle-manifest.json')
      res.type('application/json')
      res.sendFile(manifestPath)
    })

    // Serve all static assets.
    app.use(express.static(resolvedStaticRoot, { index: false }))

    // SPA history-mode fallback. Must NOT catch /api/* or /health/* so the
    // existing 404 JSON handler still fires for unknown API paths.
    app.get(/^(?!\/api(\/|$)|\/health(\/|$)).*/, (req, res, next) => {
      // Skip for any request with a file extension we don't know about —
      // let it fall through to the 404 so dev tools and curl behave as
      // expected when poking at missing assets.
      if (req.path.includes('.')) return next()
      const indexPath = path.join(resolvedStaticRoot, 'index.html')
      res.sendFile(indexPath)
    })
  }

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' })
  })

  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({
        error: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      })
      return
    }
    if (env.isProduction) {
      res.status(500).json({ error: 'Internal server error' })
      return
    }
    console.error(err)
    res.status(500).json({ error: err.message ?? 'Internal server error' })
  })

  return app
}

/**
 * Resolve a static root directory spec from env into an absolute path.
 * Accepts absolute paths as-is; resolves relative paths against the backend's
 * own source dir so `FRONTEND_DIST_DIR=../frontend/dist` works from either
 * `npm start` or `node src/index.js`. Returns null if the path doesn't exist.
 */
function resolveStaticRoot(spec) {
  if (!spec) return null
  // Resolve relative paths against the current working directory (the folder
  // `npm start` / `node src/index.js` was launched from, which is backend/)
  // so `FRONTEND_DIST_DIR=../frontend/dist` means the intuitive thing.
  const abs = path.isAbsolute(spec) ? spec : path.resolve(process.cwd(), spec)
  if (!fs.existsSync(abs)) {
    console.warn('[static] FRONTEND_DIST_DIR="%s" does not exist — static serving disabled', abs)
    return null
  }
  return abs
}

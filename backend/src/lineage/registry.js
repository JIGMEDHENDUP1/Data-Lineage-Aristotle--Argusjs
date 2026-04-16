/**
 * Resolves lineage data providers for the BFF.
 * Uses the Aristotle provider exclusively.
 */
import { env } from '../config/env.js'
import { createAristotleLineagePorts } from './providers/aristotleLineagePorts.js'

/** @type {import('../types.js').LineagePortsBundle & { initialize?: () => Promise<void> } | null} */
let cached = null

/**
 * @returns {import('../types.js').LineagePortsBundle & { initialize?: () => Promise<void> }}
 */
function resolvePorts() {
  console.log('[lineage] Using Aristotle provider (API: %s)', env.aristotleApiBaseUrl)
  return createAristotleLineagePorts()
}

/**
 * @returns {import('../types.js').LineagePortsBundle}
 */
export function getLineagePorts() {
  if (!cached) {
    cached = resolvePorts()
  }
  return cached
}

/** @returns {import('../types.js').LineageMetadataPort} */
export function getLineageMetadataPort() {
  return getLineagePorts().metadata
}

/** @returns {import('../types.js').LineageMutationPort} */
export function getLineageMutationPort() {
  return getLineagePorts().mutations
}

/**
 * Initialize the provider (async load for Aristotle). Call at startup.
 * @returns {Promise<void>}
 */
export async function initializeLineagePorts() {
  const ports = getLineagePorts()
  if (typeof ports.initialize === 'function') {
    await ports.initialize()
  }
}

/**
 * Clears the cached provider. Next call to {@link getLineagePorts} rebuilds.
 */
export function resetLineagePortsCache() {
  cached = null
}

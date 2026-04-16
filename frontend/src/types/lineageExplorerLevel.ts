/**
 * Lineage Explorer UI mode (toolbar). Maps to API `layer` for graph fetches where applicable.
 * `COLUMN` is reserved for a future column-focused flow (not wired to `GET /lineage/column` yet).
 */
export type LineageExplorerLevel = 'DATASET' | 'DISTRIBUTION' | 'COLUMN'

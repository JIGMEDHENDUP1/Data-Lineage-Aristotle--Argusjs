/**
 * Shared lineage provenance, confidence, and audit formatting for graph edges,
 * column edges, and detail rollups — keeps presentation aligned across surfaces.
 */

export type LineageProvenance = 'Manual' | 'Automatic'

/** Dataset / distribution graph edges (and render model). */
export function isManualGraphLineage(
  evidenceType: string,
  manualLocked?: boolean
): boolean {
  if (manualLocked) return true
  return String(evidenceType).toUpperCase() === 'MANUAL'
}

export function graphLineageProvenance(
  evidenceType: string,
  manualLocked?: boolean
): LineageProvenance {
  return isManualGraphLineage(evidenceType, manualLocked) ? 'Manual' : 'Automatic'
}

/** Column lineage edges (no manualLocked on DTO — evidence drives provenance). */
export function columnLineageProvenance(evidenceType: string): LineageProvenance {
  return String(evidenceType).toUpperCase() === 'MANUAL' ? 'Manual' : 'Automatic'
}

/** Confidence stored as 0–1 on graph and column payloads. */
export function formatConfidencePercent01(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${Math.round(value * 100)}%`
}

export function formatIsoDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return '—'
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return d.toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })
  } catch {
    return iso
  }
}

export function formatUpdatedBy(by: string | null | undefined): string {
  if (by == null || by === '') return '—'
  return by
}

export function formatAuditSummaryLine(
  lastUpdated: string | null | undefined,
  updatedBy: string | null | undefined
): string {
  const t = formatIsoDateTimeShort(lastUpdated ?? null)
  const u = formatUpdatedBy(updatedBy)
  if (t === '—' && u === '—') return ''
  return `${u} · ${t}`
}

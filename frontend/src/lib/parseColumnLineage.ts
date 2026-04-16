/**
 * Column lineage parser for Aristotle distributiondataelementpath_set.
 *
 * PRIORITY ORDER for column lineage sources:
 *   1. resolvedLineageRelationships (structured, from backend DDEP UUID resolution)
 *   2. specific_information HTML table parsing (legacy/fallback)
 *   3. lineage_details HTML table parsing (legacy/fallback)
 *
 * lineage_details is always available as descriptive notes regardless of
 * whether structured lineage exists.
 *
 * Per the PDF (Distribution → Components tab → structure / paths):
 *
 *   lineage_relationships[]:
 *     Array of source DistributionDataElementPath UUIDs.
 *     The backend resolves these into resolvedLineageRelationships with:
 *       sourcePathId, sourceLogicalPath, sourceDistributionId,
 *       sourceDistributionName, sourceDataElementId
 *
 *   specific_information:
 *     HTML table describing column-level lineage (source distribution → source field → transform):
 *     <table>
 *       <tr><th>Source Distribution</th><th>Source Data Element</th><th>Generation</th></tr>
 *       <tr>
 *         <td>Source distribution table</td>
 *         <td><a href=".../item/605072/distribution/...#ddep-uuid" name="DOB">DOB</a></td>
 *         <td>$CURRENT_YEAR - DOB</td>
 *       </tr>
 *     </table>
 *
 *   lineage_details:
 *     Additional HTML with lineage derivation notes. May contain /item/<id>/ links
 *     or plain text describing transformation logic. We parse it both for source
 *     distribution IDs (edge building) and for display as-is in the UI.
 *
 * This module exposes:
 *   parseSpecificInformationLineage()  → structured ColumnLineageRef[]
 *   parseLineageDetailsLineage()       → structured ColumnLineageRef[] (same format, from lineage_details)
 *   extractAllColumnLineage()          → map: fieldPath → ColumnLineageRef[] (from ALL sources, prioritized)
 *   hasColumnLineage()                 → boolean
 *   stripHtmlForDisplay()              → plain text from HTML for safe UI display
 */
import type { ColumnLineageRef, FieldDef, ResolvedLineageRelationship } from '@/types/entity'

/**
 * Convert resolvedLineageRelationships into ColumnLineageRef format.
 * These are the PRIMARY source — resolved from lineage_relationships UUIDs by the backend.
 */
export function resolvedRelationshipsToRefs(resolved: ResolvedLineageRelationship[]): ColumnLineageRef[] {
  if (!resolved || !Array.isArray(resolved)) return []
  return resolved
    .filter(r => r.sourceLogicalPath || r.sourceDistributionName || r.sourcePathId)
    .map(r => ({
      sourceDistributionName: r.sourceDistributionName ?? r.sourceDistributionId ?? '',
      sourceDistributionId: r.sourceDistributionId ?? null,
      sourceFieldName: r.sourceLogicalPath ?? r.sourcePathId ?? '',
      sourceFieldEntryId: r.sourcePathId ?? null,
      transformation: null,
    }))
}

/**
 * Parse an Aristotle HTML lineage table into structured column lineage refs.
 * Used for both specific_information and lineage_details fields.
 */
export function parseSpecificInformationLineage(html: string): ColumnLineageRef[] {
  if (!html || typeof html !== 'string') return []

  const refs: ColumnLineageRef[] = []

  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html')
      const tables = doc.querySelectorAll('table')

      for (const table of tables) {
        const rows = table.querySelectorAll('tr')
        // Skip header row
        for (let i = 1; i < rows.length; i++) {
          const cells = rows[i].querySelectorAll('td')
          if (cells.length < 2) continue

          const sourceDistName = cells[0]?.textContent?.trim() ?? ''
          const sourceFieldCell = cells[1]
          const transformCell = cells.length >= 3 ? cells[2] : null

          const anchor = sourceFieldCell?.querySelector('a')
          let sourceFieldName = ''
          let sourceDistId: string | null = null
          let sourceFieldEntryId: string | null = null

          if (anchor) {
            sourceFieldName = anchor.getAttribute('name') || anchor.textContent?.trim() || ''
            const href = anchor.getAttribute('href') || ''
            const itemMatch = href.match(/\/item\/(\d+)\//)
            if (itemMatch) sourceDistId = itemMatch[1]
            const hashMatch = href.match(/#([a-f0-9-]+)/)
            if (hashMatch) sourceFieldEntryId = hashMatch[1]
          } else {
            sourceFieldName = sourceFieldCell?.textContent?.trim() ?? ''
          }

          const transformation = transformCell?.textContent?.trim() || null

          if (sourceFieldName || sourceDistName) {
            refs.push({
              sourceDistributionName: sourceDistName,
              sourceDistributionId: sourceDistId,
              sourceFieldName,
              sourceFieldEntryId,
              transformation: transformation && transformation !== '' && transformation !== ' '
                ? transformation : null,
            })
          }
        }
      }
    } catch {
      return parseWithRegex(html)
    }
  } else {
    return parseWithRegex(html)
  }

  return refs
}

/**
 * Parse lineage_details HTML for column lineage refs.
 * The lineage_details field uses the same HTML table format as specific_information
 * but may also contain plain paragraphs of text. We attempt table parsing first.
 */
export function parseLineageDetailsLineage(html: string): ColumnLineageRef[] {
  if (!html || typeof html !== 'string') return []
  // Re-use the same parser — lineage_details tables follow the same structure
  return parseSpecificInformationLineage(html)
}

/**
 * Strip HTML tags and return plain text for safe display in the UI.
 */
export function stripHtmlForDisplay(html: string): string {
  if (!html || typeof html !== 'string') return ''
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html')
      return doc.body.textContent?.trim() ?? ''
    } catch {
      // fall through to regex
    }
  }
  return html.replace(/<[^>]*>/g, '').trim()
}

/**
 * Regex fallback for non-browser environments.
 */
function parseWithRegex(html: string): ColumnLineageRef[] {
  const refs: ColumnLineageRef[] = []
  const rowRegex = /<tr[^>]*>\s*<td[^>]*>(.*?)<\/td>\s*<td[^>]*>(.*?)<\/td>(?:\s*<td[^>]*>(.*?)<\/td>)?/gi
  let match: RegExpExecArray | null

  while ((match = rowRegex.exec(html)) !== null) {
    const distNameHtml = match[1] || ''
    const fieldHtml = match[2] || ''
    const transformHtml = match[3] || ''

    if (distNameHtml.includes('<th') || fieldHtml.includes('<th')) continue

    const sourceDistName = stripHtml(distNameHtml).trim()
    const anchorMatch = fieldHtml.match(/<a[^>]*(?:name="([^"]*)")?[^>]*href="([^"]*)"[^>]*(?:name="([^"]*)")?[^>]*>(.*?)<\/a>/i)
    let sourceFieldName = ''
    let sourceDistId: string | null = null
    let sourceFieldEntryId: string | null = null

    if (anchorMatch) {
      sourceFieldName = anchorMatch[1] || anchorMatch[3] || stripHtml(anchorMatch[4]).trim()
      const href = anchorMatch[2] || ''
      const itemMatch = href.match(/\/item\/(\d+)\//)
      if (itemMatch) sourceDistId = itemMatch[1]
      const hashMatch = href.match(/#([a-f0-9-]+)/)
      if (hashMatch) sourceFieldEntryId = hashMatch[1]
    } else {
      sourceFieldName = stripHtml(fieldHtml).trim()
    }

    const transformation = stripHtml(transformHtml).trim() || null

    if (sourceFieldName || sourceDistName) {
      refs.push({
        sourceDistributionName: sourceDistName,
        sourceDistributionId: sourceDistId,
        sourceFieldName,
        sourceFieldEntryId,
        transformation: transformation && transformation !== '' ? transformation : null,
      })
    }
  }

  return refs
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '')
}

/**
 * Extract all column lineage from a list of fields.
 *
 * PRIORITY ORDER per field:
 *   1. resolvedLineageRelationships (structured, from lineage_relationships UUIDs)
 *   2. specific_information HTML parsing (legacy fallback)
 *   3. lineage_details HTML parsing (legacy fallback, deduped)
 *
 * Returns a map: targetFieldPath → ColumnLineageRef[]
 */
export function extractAllColumnLineage(fields: FieldDef[]): Map<string, ColumnLineageRef[]> {
  const map = new Map<string, ColumnLineageRef[]>()
  for (const field of fields) {
    const refs: ColumnLineageRef[] = []

    // PRIMARY: resolved lineage_relationships from backend
    if (field.resolvedLineageRelationships && field.resolvedLineageRelationships.length > 0) {
      refs.push(...resolvedRelationshipsToRefs(field.resolvedLineageRelationships))
    }

    // FALLBACK: HTML parsing from specific_information
    if (field.specificInformation) {
      const htmlRefs = parseSpecificInformationLineage(field.specificInformation)
      for (const ref of htmlRefs) {
        // Don't duplicate if already covered by structured lineage
        const isDupe = refs.some(
          r => r.sourceFieldName === ref.sourceFieldName &&
               r.sourceDistributionId === ref.sourceDistributionId
        )
        if (!isDupe) refs.push(ref)
      }
    }

    // FALLBACK: HTML parsing from lineage_details
    if (field.lineageDetails) {
      const detailRefs = parseLineageDetailsLineage(field.lineageDetails)
      for (const ref of detailRefs) {
        const isDupe = refs.some(
          r => r.sourceFieldName === ref.sourceFieldName &&
               r.sourceDistributionId === ref.sourceDistributionId
        )
        if (!isDupe) refs.push(ref)
      }
    }

    if (refs.length > 0) {
      map.set(field.path, refs)
    }
  }
  return map
}

/**
 * Check whether any fields have column-level lineage data.
 * Checks all sources: resolvedLineageRelationships, specific_information, lineage_details.
 */
export function hasColumnLineage(fields: FieldDef[]): boolean {
  return fields.some(f =>
    (f.resolvedLineageRelationships && f.resolvedLineageRelationships.length > 0) ||
    (f.specificInformation && parseSpecificInformationLineage(f.specificInformation).length > 0) ||
    (f.lineageDetails && parseLineageDetailsLineage(f.lineageDetails).length > 0)
  )
}

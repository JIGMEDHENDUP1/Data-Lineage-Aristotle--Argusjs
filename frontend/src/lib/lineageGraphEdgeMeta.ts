import {
  formatConfidencePercent01,
  formatIsoDateTimeShort,
  formatUpdatedBy,
  graphLineageProvenance,
} from '@/lib/lineageEvidenceAuditUi'
import type { GraphEdgeMetaBadge, GraphRenderEdge } from '@/types/graphRenderModel'

/** Default pills for list rendering; override via `resolveEdgeMeta` on `LineageGraphView`. */
export function defaultEdgeMetaBadges(edge: GraphRenderEdge): GraphEdgeMetaBadge[] {
  const prov = graphLineageProvenance(edge.evidenceType, edge.manualLocked)
  const badges: GraphEdgeMetaBadge[] = [
    {
      key: 'provenance',
      text: prov,
      variant: prov === 'Manual' ? 'accent' : 'muted',
    },
    { key: 'edgeKind', text: edge.edgeKind, variant: 'default' },
    { key: 'evidence', text: edge.evidenceType, variant: 'muted' },
    {
      key: 'confidence',
      text: formatConfidencePercent01(edge.confidence),
      variant: 'muted',
    },
  ]
  if (edge.lastUpdated) {
    badges.push({
      key: 'updatedAt',
      text: formatIsoDateTimeShort(edge.lastUpdated),
      variant: 'muted',
    })
  }
  const by = formatUpdatedBy(edge.updatedBy)
  if (by !== '—') {
    badges.push({ key: 'updatedBy', text: `by ${by}`, variant: 'muted' })
  }
  if (edge.source) {
    const short = edge.source.length > 42 ? `${edge.source.slice(0, 40)}…` : edge.source
    badges.push({ key: 'source', text: short, variant: 'muted' })
  }
  return badges
}

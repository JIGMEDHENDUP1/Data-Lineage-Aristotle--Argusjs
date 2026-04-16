import type { ColumnLineageEdgeDto, ColumnLineageResponse, ColumnRefDto } from '@/types/lineage'

/** Map dataset id → display name from a column-lineage payload. */
export function datasetNameMapFromColumnResponse(res: ColumnLineageResponse): Map<string, string> {
  const m = new Map<string, string>()
  for (const n of res.datasetNodes) {
    m.set(n.id, n.name)
  }
  return m
}

export function formatColumnRef(ref: ColumnRefDto, names: Map<string, string>): string {
  const name = names.get(ref.datasetId)
  const ds = name ?? ref.datasetId
  return `${ds}.${ref.fieldPath}`
}

export function formatColumnEdgeEndpoints(
  edge: ColumnLineageEdgeDto,
  names: Map<string, string>
): { fromLabel: string; toLabel: string } {
  return {
    fromLabel: formatColumnRef(edge.from, names),
    toLabel: formatColumnRef(edge.to, names),
  }
}

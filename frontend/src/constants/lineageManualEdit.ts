/** Edge kinds accepted by the BFF for dataset/distribution lineage adds. */
export const MANUAL_EDGE_KIND_OPTIONS = ['PROVENANCE', 'MANUAL', 'COPY', 'TRANSFORMED', 'VIEW'] as const

/** Evidence types shown in the editor. */
export const MANUAL_EDIT_EVIDENCE_OPTIONS = [
  'MANUAL',
  'OPENLINEAGE_EVENT',
  'SQL_PARSE',
  'NAME_MATCH',
] as const

export const DEFAULT_ACTOR = 'editor@lineage.local'

/** BFF error envelope */
export interface ApiErrorBody {
  error: string
  details?: unknown
}

export interface HealthResponse {
  status: string
}

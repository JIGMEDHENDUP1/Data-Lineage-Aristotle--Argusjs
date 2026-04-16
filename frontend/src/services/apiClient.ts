import { buildApiUrl } from '@/config/apiEnv'
import type { ApiErrorBody } from '@/types/common'

export class ApiError extends Error {
  readonly status: number
  readonly body: ApiErrorBody | unknown

  constructor(status: number, message: string, body: ApiErrorBody | unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

function buildPath(path: string, query?: Record<string, string | number | boolean | undefined | null>): string {
  return buildApiUrl(path, query)
}

export async function apiGetJson<T>(path: string, query?: Record<string, string | number | boolean | undefined | null>): Promise<T> {
  const target = buildPath(path, query)
  const res = await fetch(target, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  })
  return parseJsonResponse<T>(res)
}

export type ApiPostOptions = {
  /** Merged into fetch headers (e.g. `x-lineage-user` for audit). */
  headers?: Record<string, string>
}

export async function apiPostJson<T, B = unknown>(
  path: string,
  body: B,
  options?: ApiPostOptions
): Promise<T> {
  const target = buildPath(path)
  const res = await fetch(target, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...options?.headers,
    },
    body: JSON.stringify(body),
  })
  return parseJsonResponse<T>(res)
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text) as unknown
    } catch {
      data = { error: text }
    }
  }
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data !== null && 'error' in data && typeof (data as ApiErrorBody).error === 'string'
        ? (data as ApiErrorBody).error
        : res.statusText
    throw new ApiError(res.status, msg, data)
  }
  return data as T
}

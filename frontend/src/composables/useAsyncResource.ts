import { onMounted, ref, type Ref } from 'vue'
import { ApiError } from '@/services/apiClient'

export interface UseAsyncResourceOptions {
  /** When true (default), runs the loader once on mount. */
  immediate?: boolean
}

export interface UseAsyncResourceReturn<T> {
  data: Ref<T | undefined>
  loading: Ref<boolean>
  error: Ref<string | null>
  errorStatus: Ref<number | null>
  execute: () => Promise<void>
}

/**
 * Shared loading / error pattern for page-level API calls.
 * Surfaces `ApiError` message + HTTP status; other errors become a generic message.
 *
 * Destructure in `<script setup>` (`const { data, loading, error } = useAsyncResource(...)`) so
 * refs unwrap in `<template>`.
 */
export function useAsyncResource<T>(
  loader: () => Promise<T>,
  options: UseAsyncResourceOptions = {}
): UseAsyncResourceReturn<T> {
  const { immediate = true } = options
  const data = ref<T | undefined>(undefined)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const errorStatus = ref<number | null>(null)

  async function execute(): Promise<void> {
    loading.value = true
    error.value = null
    errorStatus.value = null
    try {
      data.value = await loader()
    } catch (e) {
      data.value = undefined
      if (e instanceof ApiError) {
        error.value = e.message
        errorStatus.value = e.status
      } else if (e instanceof Error) {
        error.value = e.message
      } else {
        error.value = 'Request failed'
      }
    } finally {
      loading.value = false
    }
  }

  if (immediate) {
    onMounted(() => {
      void execute()
    })
  }

  return { data, loading, error, errorStatus, execute } as UseAsyncResourceReturn<T>
}

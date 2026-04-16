import { onMounted, ref } from 'vue'
import { fetchHealth } from '@/services/healthApi'

/** Polls root `/health` once on mount — proves Vite proxy + API are reachable. */
export function useBackendStatus() {
  const loading = ref(true)
  const ok = ref<boolean | null>(null)
  const errorMessage = ref<string | null>(null)

  onMounted(async () => {
    loading.value = true
    errorMessage.value = null
    try {
      const res = await fetchHealth()
      ok.value = res.status === 'ok'
    } catch (e) {
      ok.value = false
      errorMessage.value = e instanceof Error ? e.message : 'Unknown error'
    } finally {
      loading.value = false
    }
  })

  return { loading, ok, errorMessage }
}

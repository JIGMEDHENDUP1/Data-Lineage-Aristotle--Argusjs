<script setup lang="ts">
defineProps<{
  label?: string
}>()
</script>

<template>
  <p class="loading-state" role="status" aria-live="polite">
    {{ label ?? 'Loading…' }}
  </p>
</template>

<style scoped>
.loading-state {
  margin: 0;
  color: var(--dl-text-muted, #64748b);
  font-size: 0.875rem;
  font-weight: 500;
}
</style>

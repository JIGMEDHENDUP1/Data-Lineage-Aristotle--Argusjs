<script setup lang="ts">
defineProps<{
  message: string | null
  status?: number | null
}>()
</script>

<template>
  <div v-if="message" class="api-error-alert" role="alert">
    <span v-if="status != null" class="api-error-alert__status">{{ status }}</span>
    <span class="api-error-alert__msg">{{ message }}</span>
  </div>
</template>

<style scoped>
.api-error-alert {
  padding: 0.65rem 0.9rem;
  border-radius: var(--dl-radius-sm, 6px);
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #991b1b;
  font-size: 0.875rem;
  line-height: 1.45;
  box-shadow: 0 1px 2px rgba(153, 27, 27, 0.06);
}

.api-error-alert__status {
  display: inline-block;
  margin-right: 0.5rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.api-error-alert__msg {
  white-space: pre-wrap;
}
</style>

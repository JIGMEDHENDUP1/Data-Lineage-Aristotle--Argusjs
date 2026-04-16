<script setup lang="ts">
import { RouterLink, useRoute } from 'vue-router'

const route = useRoute()
</script>

<template>
  <div class="page">
    <h1 class="page__title">Page not found</h1>
    <p class="page__lead">The path <code>{{ route.path }}</code> does not exist.</p>
    <RouterLink to="/" class="link">Back to home</RouterLink>
  </div>
</template>

<style scoped>
.page__title {
  font-size: 1.5rem;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--dl-heading, #0f172a);
  margin: 0 0 0.35rem;
}

.page__lead {
  margin: 0 0 1rem;
  color: var(--dl-text-muted, #64748b);
  font-size: 0.875rem;
}

code {
  font-size: 0.85em;
  background: var(--dl-surface-inset, #f1f5f9);
  padding: 0.12em 0.4em;
  border-radius: var(--dl-radius-sm, 6px);
  border: 1px solid var(--dl-border, #e2e8f0);
}

.link {
  color: var(--dl-accent-strong, #1d4ed8);
  font-weight: 600;
  text-decoration: none;
}

.link:hover {
  text-decoration: underline;
}
</style>

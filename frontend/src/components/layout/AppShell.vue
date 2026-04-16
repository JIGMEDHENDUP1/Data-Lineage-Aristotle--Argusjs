<script setup lang="ts">
import { RouterLink, RouterView } from 'vue-router'
import { useRoute } from 'vue-router'

const route = useRoute()

const nav = [
  { to: '/', label: 'Home', exact: true },
  { to: '/lineage', label: 'Lineage', exact: false },
  { to: '/impact', label: 'Impact', exact: false },
] as const

function isActive(path: string, exact: boolean): boolean {
  if (exact) {
    return route.path === path || route.path === `${path}/`
  }
  return route.path === path || route.path.startsWith(`${path}/`)
}
</script>

<template>
  <div class="app-shell">
    <header class="app-shell__header">
      <RouterLink to="/" class="brand">Data Lineage</RouterLink>
      <nav class="nav" aria-label="Primary">
        <RouterLink
          v-for="item in nav"
          :key="item.to"
          :to="item.to"
          class="nav__link"
          :class="{ 'nav__link--active': isActive(item.to, item.exact) }"
        >
          {{ item.label }}
        </RouterLink>
      </nav>
    </header>
    <main class="app-shell__main">
      <RouterView />
    </main>
  </div>
</template>

<style scoped>
.app-shell {
  height: 100vh;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--dl-page-bg, #eef2f6);
  color: var(--dl-heading, #0f172a);
  overflow: hidden;
}

.app-shell__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.65rem 1.5rem;
  border-bottom: 1px solid var(--dl-border, #e2e8f0);
  background: var(--dl-surface, #fff);
  box-shadow: 0 1px 0 rgba(15, 23, 42, 0.04);
  flex-shrink: 0;
}

.brand {
  font-weight: 600;
  font-size: 1rem;
  letter-spacing: -0.02em;
  color: inherit;
  text-decoration: none;
}

.brand:hover {
  color: var(--dl-accent, #2563eb);
}

.nav {
  display: flex;
  gap: 0.2rem;
  padding: 0.2rem;
  background: var(--dl-surface-inset, #f1f5f9);
  border-radius: var(--dl-radius-md, 10px);
  border: 1px solid var(--dl-border, #e2e8f0);
}

.nav__link {
  padding: 0.4rem 0.85rem;
  border-radius: var(--dl-radius-sm, 6px);
  color: var(--dl-text-muted, #64748b);
  text-decoration: none;
  font-size: 0.875rem;
  font-weight: 500;
}

.nav__link:hover {
  background: var(--dl-surface, #fff);
  color: var(--dl-heading, #0f172a);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
}

.nav__link--active {
  background: var(--dl-surface, #fff);
  color: var(--dl-accent-strong, #1d4ed8);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
}

.app-shell__main {
  flex: 1 1 0;
  min-height: 0;
  padding: 1rem 1.5rem 1.25rem;
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
</style>

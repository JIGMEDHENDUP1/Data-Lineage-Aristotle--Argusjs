import { createRouter, createWebHistory } from 'vue-router'
import type { RouteLocationNormalized } from 'vue-router'
import AppShell from '@/components/layout/AppShell.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      component: AppShell,
      children: [
        {
          path: '',
          name: 'home',
          component: () => import('@/pages/HomeView.vue'),
          meta: { title: 'Home' },
        },
        {
          path: 'lineage',
          name: 'lineage-explorer',
          component: () => import('@/pages/LineageExplorerView.vue'),
          meta: { title: 'Lineage explorer' },
        },
        {
          path: 'impact',
          name: 'impact-analysis',
          component: () => import('@/pages/ImpactAnalysisView.vue'),
          meta: { title: 'Impact analysis' },
        },
        {
          path: ':pathMatch(.*)*',
          name: 'not-found',
          component: () => import('@/pages/NotFoundView.vue'),
          meta: { title: 'Not found' },
        },
      ],
    },
  ],
})

router.afterEach((to: RouteLocationNormalized) => {
  const title = to.meta.title
  document.title = typeof title === 'string' ? `${title} · Data Lineage` : 'Data Lineage'
})

export default router

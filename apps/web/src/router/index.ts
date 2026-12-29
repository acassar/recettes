import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import AppLayout from '@/layouts/AppLayout.vue'

declare module 'vue-router' {
  interface RouteMeta {
    /** Accessible sans avoir choisi de groupe ni de personne. */
    public?: boolean
  }
}

export const routes: RouteRecordRaw[] = [
  {
    path: '/g/:token',
    name: 'who',
    component: () => import('@/views/WhoAreYouView.vue'),
    props: true,
    meta: { public: true },
  },
  {
    path: '/bienvenue',
    name: 'welcome',
    component: () => import('@/views/WelcomeView.vue'),
    meta: { public: true },
  },
  {
    // Plein écran, sans barre du bas : le bouton « Voir N recettes » la remplace.
    path: '/recherche/filtres',
    name: 'search-filters',
    component: () => import('@/views/SearchFiltersView.vue'),
  },
  {
    // Plein écran : on cuisine, rien d'autre à l'écran que l'étape.
    path: '/recettes/:id/suivre',
    name: 'follow',
    component: () => import('@/views/FollowRecipeView.vue'),
    props: true,
  },
  {
    path: '/',
    component: AppLayout,
    children: [
      { path: '', name: 'home', component: () => import('@/views/HomeView.vue') },
      { path: 'recherche', name: 'search', component: () => import('@/views/SearchView.vue') },
      { path: 'ajouter', name: 'add', component: () => import('@/views/RecipeFormView.vue') },
      { path: 'courses', name: 'shopping', component: () => import('@/views/ShoppingView.vue') },
      { path: 'favoris', name: 'favorites', component: () => import('@/views/FavoritesView.vue') },
      { path: 'groupes', name: 'groups', component: () => import('@/views/GroupsView.vue') },
      {
        path: 'recettes/:id',
        name: 'recipe',
        component: () => import('@/views/RecipeView.vue'),
        props: true,
      },
      {
        path: 'recettes/:id/modifier',
        name: 'edit',
        component: () => import('@/views/RecipeFormView.vue'),
        props: true,
      },
      { path: 'catalogue', name: 'catalog', component: () => import('@/views/CatalogView.vue') },
      { path: 'corbeille', name: 'trash', component: () => import('@/views/TrashView.vue') },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
})

/**
 * Sans groupe ni personne choisie, on renvoie vers « Qui es-tu ? » (si un lien
 * est connu) ou vers l'écran d'accueil qui explique comment entrer.
 */
router.beforeEach(async (to) => {
  if (to.meta.public) return true
  const session = useSessionStore()
  await session.restore()
  if (session.isReady) return true
  if (session.token) return { name: 'who', params: { token: session.token } }
  return { name: 'welcome' }
})

export default router

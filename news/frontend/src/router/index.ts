import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import ArticleDetailView from '../views/ArticleDetailView.vue'
import BookmarksView from '../views/BookmarksView.vue'
import HistoryView from '../views/HistoryView.vue'

export default createRouter({
  history: createWebHashHistory(),
  scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition) return savedPosition
    return { top: 0 }
  },
  routes: [
    { path: '/contribute', name: 'contribute', component: () => import('../views/ContributeView.vue') },
    { path: '/editor', name: 'editor', component: () => import('../views/EditorView.vue') },
    { path: '/', name: 'home', component: HomeView },
    { path: '/article/:id', name: 'article', component: ArticleDetailView },
    { path: '/bookmarks', name: 'bookmarks', component: BookmarksView },
    { path: '/history', name: 'history', component: HistoryView }
  ]
})

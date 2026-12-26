import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import ArticleDetailView from '../views/ArticleDetailView.vue'
import BookmarksView from '../views/BookmarksView.vue'

export default createRouter({
  history: createWebHashHistory(),
  scrollBehavior() {
    return { top: 0 }
  },
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/article/:id', name: 'article', component: ArticleDetailView },
    { path: '/bookmarks', name: 'bookmarks', component: BookmarksView }
  ]
})

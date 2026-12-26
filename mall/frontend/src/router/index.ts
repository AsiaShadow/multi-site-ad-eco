import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import ProductDetailView from '../views/ProductDetailView.vue'
import FavoritesView from '../views/FavoritesView.vue'
import MerchantView from '../views/MerchantView.vue'

const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior() {
    return { top: 0 }
  },
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/product/:id', name: 'product', component: ProductDetailView },
    { path: '/favorites', name: 'favorites', component: FavoritesView },
    { path: '/merchant', name: 'merchant', component: MerchantView }
  ]
})

export default router

import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import ProductDetailView from '../views/ProductDetailView.vue'
import FavoritesView from '../views/FavoritesView.vue'
import HistoryView from '../views/HistoryView.vue'
import MerchantView from '../views/MerchantView.vue'

const router = createRouter({
  history: createWebHashHistory(),
  async scrollBehavior(to, from, savedPosition) {
    if (savedPosition) {
      if(to.name==='home'){
        // Vue Router restores the scroll offset before the asynchronous catalog has its final height.
        const deadline=performance.now()+2200
        while(!document.querySelector('[data-products-ready],.empty-card') && performance.now()<deadline){
          await new Promise(resolve=>setTimeout(resolve,25))
        }
        if(!document.querySelector('.filter-section'))return false
      }
      return savedPosition
    }
    if(to.name==='home' && from.name==='home' && to.query.q===from.query.q)return false
    return { top: 0 }
  },
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/product/:id', name: 'product', component: ProductDetailView },
    { path: '/favorites', name: 'favorites', component: FavoritesView },
    { path: '/history', name: 'history', component: HistoryView },
    { path: '/merchant', name: 'merchant', component: MerchantView }
  ]
})

export default router

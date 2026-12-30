import { createRouter, createWebHashHistory } from 'vue-router'
import HomeView from '../views/HomeView.vue'
import FeedView from '../views/FeedView.vue'
import WatchView from '../views/WatchView.vue'
import ChannelView from '../views/ChannelView.vue'
import SubscriptionsView from '../views/SubscriptionsView.vue'
import HistoryView from '../views/HistoryView.vue'
import StudioView from '../views/StudioView.vue'
import ReviewView from '../views/ReviewView.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/shorts', name: 'shorts', component: FeedView },
    { path: '/watch/:id', name: 'watch', component: WatchView },
    { path: '/channel/:handle', name: 'channel', component: ChannelView },
    { path: '/subscriptions', name: 'subscriptions', component: SubscriptionsView },
    { path: '/history', name: 'history', component: HistoryView },
    { path: '/studio', name: 'studio', component: StudioView },
    { path: '/review', name: 'review', component: ReviewView },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ],
  scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition) return savedPosition
    return { top: 0 }
  }
})

export default router


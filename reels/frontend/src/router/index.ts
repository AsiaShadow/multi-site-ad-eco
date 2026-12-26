import { createRouter, createWebHashHistory } from 'vue-router'
import FeedView from '../views/FeedView.vue'

export default createRouter({
  history: createWebHashHistory(),
  routes: [{ path: '/', name: 'feed', component: FeedView }]
})

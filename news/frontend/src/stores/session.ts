import { reactive } from 'vue'
import { newsApi, type HistoryItem, type UserMe } from '../api/client'

export const newsSession = reactive({
  me: { id: 0, username: '', role: '', linked: false } as UserMe,
  loaded: false,
  topics: [] as string[],
  topicBusy: false,
  authOpen: false,
  recentHistory: [] as HistoryItem[],
  historyPaused: false,
  historyPersonalized: true,
  historyEpoch: 0,
  toasts: [] as Array<{ id: number; text: string; type: 'info' | 'success' | 'error' }>
})

let seq = 1
export function notify(text: string, type: 'info' | 'success' | 'error' = 'info') {
  const id = seq++
  newsSession.toasts.push({ id, text, type })
  setTimeout(() => {
    const idx = newsSession.toasts.findIndex((t) => t.id === id)
    if (idx >= 0) newsSession.toasts.splice(idx, 1)
  }, 3200)
}

export function openPrivacyPanel() {
  window.dispatchEvent(new Event('open-privacy'))
}

export async function refreshMe() {
  newsSession.historyEpoch++
  const epoch=newsSession.historyEpoch
  newsSession.topics=[]
  newsSession.recentHistory=[]
  try {
    newsSession.me = await newsApi.getMe()
  } catch {
    newsSession.me = { id: 0, username: '', role: '', linked: false }
  }
  if (newsSession.me.id > 0) {
    await Promise.all([refreshHistorySummary(),newsApi.topics().then(data=>{
      if(epoch===newsSession.historyEpoch)newsSession.topics=data.topics
    }).catch(()=>notify('主题加载失败，请刷新','error'))])
  } else {
    newsSession.recentHistory = []
    newsSession.historyPaused = false
    newsSession.historyPersonalized = true
  }
  newsSession.loaded=true
}

export async function refreshHistorySummary() {
  if (newsSession.me.id <= 0) {
    newsSession.recentHistory = []
    return
  }
  try {
    const epoch=newsSession.historyEpoch
    const res = await newsApi.getHistory()
    if(epoch!==newsSession.historyEpoch)return
    newsSession.recentHistory = Array.isArray(res.items) ? res.items : []
    newsSession.historyPaused = Boolean(res.paused)
    newsSession.historyPersonalized = res.personalized !== false
  } catch {
    newsSession.recentHistory = []
  }
}

export async function recordArticleVisit(articleId: number, positionPercent: number, epochAtStart: number) {
  if (newsSession.me.id <= 0 || newsSession.historyPaused) return
  if (epochAtStart !== newsSession.historyEpoch) return
  try {
    const clamped = Math.min(100, Math.max(0, Math.round(positionPercent)))
    await newsApi.postHistory({ action: 'visit', id: articleId, position: clamped })
  } catch {
    // 非阻塞
  }
}

export async function toggleTopic(topic:string){
  if(!newsSession.me.id){newsSession.authOpen=true;return}
  if(newsSession.topicBusy)return
  const uid=newsSession.me.id
  newsSession.topicBusy=true
  try{
    const enabled=!newsSession.topics.includes(topic)
    const result=await newsApi.topics({topic,enabled})
    if(uid!==newsSession.me.id)return
    newsSession.topics=result.topics
    notify(enabled?'已加入我的关注':'已取消关注','success')
  }catch(e:any){notify(e.message,'error')}
  finally{newsSession.topicBusy=false}
}

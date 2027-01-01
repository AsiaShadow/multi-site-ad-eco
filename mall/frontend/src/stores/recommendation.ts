// No account, approval code or tracking identifier is persisted by the UI.
export const canRecommend = window.top === window && (location.protocol === 'https:' ||
  (location.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)))

type Product = {id:number; title:string; category:string}
type Partner = {site:string; name:string; origin:string; sameSite:boolean}
type Approval = {site:string; host:string; sameSite:boolean; challenge?:string; code?:string}
type Grant = {site:string; name:string; expires:string; valid?:boolean; productId?:number; category?:string; title?:string}
export interface RecommendationOptions {
  ads:string
  item:Product | null
  targets:Partner[]
  automatic:Grant[]
  active:Grant[]
}

async function request<T>(action:string, args:Record<string,unknown>={}):Promise<T> {
  if (!canRecommend) throw Error('请在商城安全页面管理授权。')
  const result = await fetch('/mall/api/local/recommend', {
    method:'POST', redirect:'error', cache:'no-store', credentials:'same-origin',
    headers:{'Content-Type':'application/json'}, body:JSON.stringify({action,...args}),
    signal:AbortSignal.timeout(9000)
  })
  if (!result.ok) throw Error('推荐服务暂不可用。')
  return result.json()
}

// The shop notes the most recent item locally. Only its server can decide whether
// the browser has an active grant and which approved sites can receive updates.
let pendingVisit:Promise<void> | undefined
export function noteProductVisit(productId:number) {
  if (!canRecommend) return
  pendingVisit=request('recent',{productId}).then(()=>{},()=>{})
}

export async function recommendationOptions() {
  await pendingVisit
  const data=await request<RecommendationOptions>('options')
  if (!Array.isArray(data.automatic) || !Array.isArray(data.targets) || !Array.isArray(data.active))
    throw Error('请先更新商城和广告平台。')
  return data
}

export async function authorizePartners(options:RecommendationOptions, sites:string[]) {
  const targets=options.targets.filter(row=>sites.includes(row.site))
    .map(({site,origin})=>({site,host:origin}))
  if (!targets.length || targets.length!==sites.length || targets.length>20) throw Error('请重新选择网站。')
  const {ads,approvals}=await request<{ads:string; approvals:Approval[]}>('auto',{
    targets, productId:options.item?.id ?? 0
  })

  // A browser can silently decline cross-site storage even on HTTP 200. Never
  // interpret a successful response as proof that this visitor can be matched.
  const external=approvals.filter(row=>!row.sameSite)
  const results=await Promise.allSettled(external.map(async ({site,host,challenge,code})=>{
    if (!challenge || !code || ads!==options.ads || !ads.startsWith('https://') ||
        !targets.some(row=>row.site===site && row.host===host)) throw Error()
    const res=await fetch(ads+'/ads/web/remember',{
      method:'POST', credentials:'include', cache:'no-store', redirect:'error',
      referrerPolicy:'origin', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({site,host,challenge,code}), signal:AbortSignal.timeout(4500)
    })
    if (!res.ok) throw Error()
  }))
  return {failed:results.some(r=>r.status==='rejected'), external:external.length}
}

export function revokeRecommendation(site?:string):Promise<{pending?:boolean}> {
  return site ? request('remove',{site}) : request('reset')
}

import {ref} from 'vue'
import {reelsApi} from '../api/client'
import {reelsSession,notify} from './session'
export const unread=ref(new Set<number>())
export const unavailable=ref(false)
export const marking=ref(false)
let owner=0,version=0
export async function refreshInbox(ids?:number[]){
  const uid=reelsSession.me.id
  if(uid!==owner){owner=uid;unread.value=new Set();unavailable.value=false;version++}
  if(!uid||marking.value)return
  const seq=++version
  if(ids)marking.value=true
  try{
    const result=await reelsApi.updates(ids)
    if(uid!==reelsSession.me.id||seq!==version)return
    unread.value=new Set(result.unread)
    unavailable.value=false
  }catch{
    if(uid===reelsSession.me.id&&seq===version){
      unavailable.value=true
      if(ids)notify('更新失败，请重试','error')
    }
  }finally{
    if(ids){marking.value=false;if(uid!==reelsSession.me.id)void refreshInbox()}
  }
}

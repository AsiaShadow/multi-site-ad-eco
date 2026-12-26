import {sandbox,start} from './infra.mjs'
import {performance} from 'node:perf_hooks'
import {pathToFileURL} from 'node:url'
export async function measure(){
 const samples=[]
 let errors=0
 // Anonymous test traffic only. No impressions, clicks or payments are sent.
 async function request(i){
   const news=i%2===0
   const start=performance.now()
   const r=await fetch(sandbox+(news?'/news':'/reels')+'/api/ad-requests',{
     method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slot:news?'NEWS_FEED':'REELS_CARD'}),signal:AbortSignal.timeout(5000)
   })
   if(!r.ok||r.status===204||!(await r.json()).token)throw Error('没有拿到广告素材')
   return performance.now()-start
 }
 for(let i=0;i<10;i++)await request(i)
 const t=performance.now()
 await Promise.all(Array.from({length:20},async(_,worker)=>{
   for(let n=0;n<50;n++)try{samples.push(await request(worker+n))}catch{errors++}
 }))
 samples.sort((a,b)=>a-b)
 const p95=Math.round(samples[Math.ceil(samples.length*.95)-1]||0)
 return {total:1000,concurrency:20,errors,p95,ms:Math.round(performance.now()-t)}
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
 await start(true)
 console.log(await measure())
}
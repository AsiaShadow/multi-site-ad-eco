import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

export async function deepExperience({browser,check,base,dir}){
 const ctx=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'})
 const page=await ctx.newPage()
 page.setDefaultTimeout(10000)
 const visual=(name,fn)=>check(name,fn,{page})
 const proof=async(item,name,width=390)=>{
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   item.shot=name+'-'+width+'.jpg'
   await page.screenshot({path:dir+'/'+item.shot,quality:88,animations:'disabled'})
 }
 const signup=async site=>{
   const res=await ctx.request.post(base+'/'+site+'/api/register',{data:{username:'p'+randomUUID().slice(0,8),password:randomUUID()}})
   assert.equal(res.status(),200)
 }
 try{
   await visual('商城 · 回执保留原规格和金额、筛选许可、查看原商品',async item=>{
     await signup('mall')
     await page.goto(base+'/mall/')
     await page.locator('.more-items button').click()
     await page.locator('.prod-card').filter({hasText:'随行运动水杯'}).first().locator('.bag-mini').click()
     const sheet=page.locator('.quick-buy')
     await sheet.getByText(/750 mL/).first().click()
     await sheet.getByLabel('增加数量').click()
     await sheet.locator('.buy').click()
     await page.getByText('核对并结算',{exact:true}).click()
     const [response]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('cart/simulate')),page.getByText('确认模拟结算',{exact:true}).click()])
     const bill=(await response.json()).data.receipts[0]
     assert.equal(bill.shared,false)
     assert.equal(bill.lines.length,1)
     assert.equal(bill.lines[0].quantity,2)
     assert.equal(bill.lines[0].price*2,bill.cents)
     await page.getByText('结算记录',{exact:true}).click()
     await page.getByText('允许统计',{exact:true}).click()
     await page.getByText(/没有这类记录/).waitFor()
     await page.getByText('本站留存',{exact:true}).click()
     await page.locator('.receipt-lines summary').click()
     await page.locator('.receipt-lines').getByText(/750 mL/).waitFor()
     await proof(item,'order')
     await page.locator('.receipt-lines a').click()
     assert.ok(page.url().includes('/product/'+bill.lines[0].product))
   })
   await visual('资讯 · 账号历史进度分组、组合筛选、跨页续读',async item=>{
     await signup('news')
     for(const [id,position] of [[1,42],[2,100]]){
       const r=await ctx.request.post(base+'/news/api/local/history',{data:{action:'visit',id,position}})
       assert.equal(r.status(),200)
     }
     await page.goto(base+'/news/#/history')
     const tabs=page.locator('.shelf-tabs button')
     await tabs.nth(2).click()
     await page.locator('.groups article').first().waitFor()
     assert.equal(await page.locator('.groups article').count(),1)
     assert.equal(await page.locator('.shelf-lead').count(),0)
     await tabs.nth(1).click()
     await page.locator('.shelf-lead').getByText(/42%/).waitFor()
     const field=page.locator('.ctrl-left input')
     await field.fill('404-missing-zz')
     await page.getByText('当前筛选下无匹配记录').waitFor()
     await field.fill('')
     await page.locator('.shelf-lead img').evaluate(el=>el.decode())
     await proof(item,'shelf')
     await page.locator('.continue-story').click()
     await page.locator('.art-content').waitFor()
     assert.ok(page.url().includes('pos=42'))
   })
   await visual('视频 · 时间点备注、持久化、跳播、账号隔离与删除',async item=>{
     const url=base+'/reels/#/watch/1?fromStart=1'
     await page.goto(url)
     const video=page.locator('.watch-video')
     const setTime=async sec=>{
       await page.waitForFunction(()=>document.querySelector('.watch-video')?.duration>4)
       await video.evaluate((v,t)=>{v.pause();v.currentTime=t},sec)
       await page.waitForFunction(t=>Math.abs(document.querySelector('.watch-video').currentTime-t)<0.5,sec)
     }
     await setTime(3)
     const show=page.getByTestId('moment-open'),seek=page.getByTestId('moment-seek')
     await show.click()
     await page.getByLabel('时间点备注').fill('起跑姿势 · 动作分解')
     await page.getByTestId('moment-add').click()
     await seek.getByText('起跑姿势 · 动作分解').waitFor()
     await page.reload()
     await setTime(0)
     await show.click()
     await seek.getByText('起跑姿势 · 动作分解').waitFor()
     await proof(item,'moments')
     await seek.click()
     await page.waitForFunction(()=>{const v=document.querySelector('.watch-video');return v.currentTime>=2.9&&v.currentTime<4.5})
     await video.evaluate(v=>v.pause())
     await signup('reels')
     await page.reload()
     await setTime(2)
     await show.click()
     await page.locator('.mm-empty').waitFor()
     await page.getByTestId('moment-add').click()
     for(const width of [390,768,1440]){
        await page.setViewportSize({width,height:900})
        const remove=page.getByTestId('moment-remove')
        await remove.waitFor()
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
        await remove.click({trial:true})
     }
     await page.getByTestId('moment-remove').click()
     await page.locator('.mm-empty').waitFor()
     await page.evaluate(()=>{
       const save=Storage.prototype.setItem
       Storage.prototype.setItem=function(k,v){
         if(k==='reels_video_moments_v1')throw new DOMException('full','QuotaExceededError')
         return save.call(this,k,v)
       }
     })
     await page.getByLabel('时间点备注').fill('尚未保存')
     await page.getByTestId('moment-add').click()
     await page.locator('.mm-card [role=alert]').waitFor()
     assert.equal(await seek.count(),0)
     assert.equal(await page.getByLabel('时间点备注').inputValue(),'尚未保存')
   })
 }finally{await ctx.close()}
}

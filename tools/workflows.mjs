import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

export async function workflows({browser,check,base,dir}){
 const ctx=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'})
 const page=await ctx.newPage()
 page.setDefaultTimeout(9000)
 const test=(name,fn)=>check(name,fn,{page})
 const snap=async(item,name)=>{
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   item.shot=name+'-390.jpg'
   await page.screenshot({path:dir+'/'+item.shot,quality:87,animations:'disabled'})
 }
 const signup=async site=>{
   const r=await ctx.request.post(base+'/'+site+'/api/register',{data:{username:'p'+randomUUID().slice(0,8),password:randomUUID()}})
   assert.equal(r.status(),200)
 }
 try{
  await test('商城 · 收藏筛选、选规格加购、按历史规格再次选购',async item=>{
   await signup('mall')
   await page.goto(base+'/mall/')
   await page.locator('.more-items button').click()
   const card=page.locator('.prod-card').filter({hasText:'随行运动水杯'}).first()
   await card.locator('.fav-btn').click()
   await card.locator('.fav-btn.active').waitFor()
   await page.goto(base+'/mall/#/favorites')
   await page.getByLabel('收藏排序').selectOption('low')
   await page.locator('.fav-tools input').check()
   await page.getByLabel('筛选收藏商品').fill('水杯')
   await page.locator('.fav-foot .btn-primary').first().click()
   const sheet=page.locator('.quick-buy')
   await sheet.getByText(/750 mL/).first().click()
   await sheet.locator('.buy').click()
   await page.getByText('核对并结算',{exact:true}).click()
   await page.getByText('确认模拟结算',{exact:true}).click()
   await page.getByText('结算记录',{exact:true}).click()
   await page.locator('.receipt-lines summary').click()
   await page.getByText('再次选购',{exact:true}).click()
   await sheet.locator('.prior').waitFor()
   assert.match(await sheet.locator('.prior').innerText(),/750 mL[\s\S]*已选上次规格/)
   assert.match(await sheet.locator('.selection').innerText(),/750 mL/)
   await snap(item,'repurchase')
   await sheet.locator('.buy').click()
   await page.locator('.cart-row').filter({hasText:'750 mL'}).waitFor()
  })
  await test('资讯 · 刷新后恢复未同步稿件、保存到服务器并清除副本',async item=>{
   await signup('news')
   await page.goto(base+'/news/#/contribute')
   const title='旅行耳机实测 '+randomUUID().slice(0,6)
   await page.locator('#ed-title').fill(title)
   await page.locator('#ed-content').fill('通勤环境测试。第一段。')
   await page.getByText(/本页已暂存/).waitFor()
   await page.reload()
   await page.getByText('恢复编辑',{exact:true}).waitFor()
   await page.locator('.recovery').evaluate(x=>x.scrollIntoView({block:'center'}))
   await snap(item,'draft')
   await page.getByText('恢复编辑',{exact:true}).click()
   assert.equal(await page.locator('#ed-title').inputValue(),title)
   assert.equal(await page.locator('#ed-content').inputValue(),'通勤环境测试。第一段。')
   await page.keyboard.press('Control+s')
   await page.locator('.mine-item').filter({hasText:title}).waitFor()
   await page.reload()
   await page.locator('.mine-item').filter({hasText:title}).waitFor()
   assert.equal(await page.locator('.recovery').count(),0)
  })
  await test('资讯 · 禁止浏览器暂存时仍可手动保存',async()=>{
   await page.evaluate(()=>{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.startsWith('tide:compose:'))throw Error('Storage full');return set.call(this,k,v)}})
   const title='本地不可用时的草稿 '+randomUUID().slice(0,6)
   await page.locator('#ed-title').fill(title)
   await page.getByText(/本地空间不可用/).waitFor()
   await page.getByTestId('editorial-save-draft').click()
   await page.locator('.mine-item').filter({hasText:title}).waitFor()
  })
 }finally{await ctx.close()}
}

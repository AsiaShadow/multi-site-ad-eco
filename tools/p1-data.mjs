// Demo-only, one atomic batch per database. Never reuse a customer's primary key.
import fs from 'node:fs'
import {network} from './p1-network.mjs'
const cats=['sports','audio','camera','outdoor']
const authors='田野 阿沐 跑道上的鹿 方圆 声音放映室 橙子录音 海盐 南风工作室 定焦小雨 老周看光 浅景深 一格日记 风从山谷来 北坡林场 原野观察员 白昼以北'.split(' ')
const lines=fs.readFileSync('tools/fieldnotes.txt','utf8').trim().split(/\r?\n/).map(x=>x.split('|'))
const q=x=>typeof x==='number'?String(x):"'"+String(x).replaceAll("'","''")+"'"
const insert=(table,fields,values,time='')=>'INSERT INTO '+table+' ('+fields+') VALUES ('+values.map(q).join(',')+time+');'
function media(site){
 const examples=fs.readFileSync('tools/dispatches.txt','utf8').trim().split(/\r?\n/)
 if(examples.length!==lines.length)throw Error('请检查专题索引')
 return lines.map(([title,tag,a,b,c],i)=>{
   const g=Math.floor(i/10),j=i%10,author=g*4+j%4,name='motion-'+String(i+1).padStart(2,'0'),cat=cats[g]
   const views=1900+(i*7231)%79281,desk=['赛道实验室','听感研究所','街角暗房','山野备忘录'][g]
   const date=',DATE_SUB(NOW(),INTERVAL '+(j*10+g*2+1)+' HOUR)'
   if(site==='reels'){
     const dir='/reels/media/'
     if(!fs.existsSync('reels.war')&&!fs.existsSync('reels/frontend/public/media/'+name+'.mp4'))throw Error('缺少视频 '+name)
     return insert('short_videos','category,title,description,creator_name,creator_handle,creator_avatar,video_url,poster_url,duration_sec,tags,music_title,view_count,like_count,bookmark_count,share_count,created_at',
       [cat,title,a+'。'+b+'。'+c+'。',authors[author],'@field_'+author,dir+'poster-'+cat+(j%2?'-2':'')+'.jpg',dir+name+'.mp4',dir+name+'.jpg',15,tag+','+desk+',动画图解','',views,Math.floor(views*.054),Math.floor(views*.016),Math.floor(views*.005)],date)
   }
   const body='<p>'+a+'。'+b+'。</p><p>'+examples[i]+'</p><p>'+c+'。</p>'
   return insert('news_articles','channel,title,summary,content,cover_image,author,source_name,tags,read_minutes,view_count,like_count,is_featured,published_at',
      [cat,title+'：'+b,examples[i],body,'/news/images/'+name+'.jpg',authors[author],desk,desk+','+tag+',图解',1,views,Math.floor(views*.026),0],date)
 })
}
const families=[
 ['随行运动水杯','容量','500 mL','750 mL',119,'旋扣防漏，单手提环','通勤和跑道补水','杯身直径与背包侧袋','清洁时取下密封圈，将杯口朝上晾干'],
 ['桌面蓝牙音箱','声道','单只','立体声套装',439,'全频单元，独立音量旋钮','卧室听音与桌面工作','桌面到后墙的距离','先把音箱放到耳朵附近的高度，再微调朝向'],
 ['彩色负片 400','包装','单卷','三卷装',89,'35 mm 画幅，每卷 36 张','城市街拍与旅行记录','相机支持的胶片规格','装卷前确认计数器归零，拍完及时标记日期'],
 ['山系搪瓷杯','容量','320 mL','480 mL',109,'卷边杯沿，宽口便于收纳','营地咖啡与野餐','手柄和收纳袋的余量','与硬质器具分袋放置，有助于减少磕碰'],
 ['轻量速干短袖','剪裁','常规版','宽松版',199,'轻量网眼，肩部平整接缝','日常慢跑与室内训练','肩宽和衣长','晾晒时翻至反面，让衣物自然风干'],
 ['黑胶唱机','套装','标准版','唱片刷套装',1399,'双速切换，阻尼唱臂','客厅听音与唱片收藏','扬声器和唱机的间距','保持底座水平，避免和低音扬声器共用松动的台面'],
 ['可变减光镜','口径','67 mm','82 mm',519,'旋转刻度，便携保护盒','溪流慢门与视频拍摄','镜头前端的滤镜口径','安装时先对齐螺纹，再慢慢旋入，试拍时观察四角'],
 ['暖光营地灯','套装','标准版','含收纳箱',369,'无级调光，提环可折叠','营地餐桌与帐篷阅读','挂点位置和照明范围','收纳前擦干灯罩，将充电线放入独立网袋']
]
function products(){
 return Array.from({length:80},(_,i)=>{
    const t=i%8,v=Math.floor(i/8),[name,kind,opt,plus,price,tag,use,measure,tip]=families[t]
    const color='松石绿 熔岩橙 海湾蓝 燕麦棕 曜石黑 雾紫 蔓越莓 湖蓝 琥珀黄 苔原绿'.split(' ')[(t+v)%10]
    const img='/mall/images/collection-'+i+'.svg',cat=cats[t%4],line='岸线 行星 松间 野渡 序曲 夜航 环岛 大地 山风 极昼'.split(' ')[v]
    const amount=price+10*v,stock=i%23===21?0:15+(i*51)%159
    const specs=[{name:kind,values:[opt,plus],options:[{extra:0,stock:Math.ceil(stock*.7)},{extra:Math.round(price*.23),stock:Math.floor(stock*.3)}]}]
    return insert('products','merchant_id,title,subtitle,category,tags,price_cents,original_price_cents,stock,sales_count,rating,cover_image,gallery_json,specs_json,description',
      [1,line+' '+name+' · '+color,tag+' · '+opt,cat,color+','+use+','+name,amount*100,(amount+30+v*10)*100,stock,243+i*113%3466,4.5+(i%5)/10,img,JSON.stringify([img,'/mall/images/news-'+cat+'.jpg']),JSON.stringify(specs),line+'系列为'+use+'设计。'+tag+'。选购前请确认'+measure+'。'+tip+'。'])
 })
}
export function expand(site,exec,qa){
 if(site==='ads'&&qa)return
 exec("CREATE TABLE IF NOT EXISTS demo_batches(code VARCHAR(40) PRIMARY KEY,created TIMESTAMP DEFAULT CURRENT_TIMESTAMP)")
 const key='v2-p1-2026'
 if(exec("SELECT COUNT(*) FROM demo_batches WHERE code='"+key+"'")==='1')return
 const rows=site==='mall'?products():site==='ads'?network(insert):media(site)
 exec((site==='ads'?"CREATE TEMPORARY TABLE sim_requests LIKE requests; ALTER TABLE sim_requests ADD stage INT;\n":"")+"START TRANSACTION;\nINSERT INTO demo_batches(code) VALUES('"+key+"');\n"+rows.join('\n')+'\nCOMMIT;')
}
// Model a closed historical network. No live credentials or links are provisioned.
export function network(insert){
 const sql=[],list=['弥光摄影社','拾音实验室','风野营地','节奏运动社'],mediaNames=['周末日历','城市跑团','山径手记','听见播客','镜头周刊','设计月报']
 for(const [i,name] of mediaNames.entries()){
   const site='showpub'+i
   sql.push(insert('members','site,name,kind,status,media_type,creative_format,share',[site,name,'PUBLISHER','FROZEN',['活动','社区','博客','播客','杂志','资讯'][i],i%2?'STANDARD':'VERTICAL',70+i*3]))
   sql.push(insert('slots','code,site,label',[site.toUpperCase()+'_FEED',site,name+' · 信息流']))
 }
 const imgs=['prod-3-camera','prod-2-headphone','prod-4-tent','prod-1-shoe'],cat=['camera','audio','outdoor','sports']
 const themes=['春季体验课','周末开放日','城市巡回展','新手入门营','会员日专场','年度精选','进阶工作坊','新品体验会','线下沙龙','双人同行','主题分享会','冬季特辑']
 for(const [i,name] of list.entries()){
   const adv='showadv'+i
   sql.push(insert('members','site,name,kind,status,balance',[adv,name,'ADVERTISER','FROZEN',5000000000]))
   for(const [j,theme] of themes.entries()){
     const key='p1-sample-'+i+'-'+j,mode=j%2?'CPC':'VCPM'
     sql.push(insert('campaigns','advertiser,requestId,productId,category,title,image,mode,price,budget,daily,status,reason,landing,media,created',
       [adv,key,j+1,cat[i],name+' · '+theme,'/mall/images/'+imgs[i]+'.jpg',mode,j%2?360000:12500000,200000000,50000000,'PAUSED','历史演示，未开通实时投放','https://'+adv+'.example.org/'+j,'showpub'+(i+j)%6],',DATE_SUB(NOW(),INTERVAL '+(28+j)+' DAY)'))
   }
 }
 let x=711
 const rand=()=>((x=x*16807%2147483647)/2147483647)
 for(let batch=0;batch<20;batch++){
   const requests=[]
   for(let k=0;k<300;k++){
     const n=batch*300+k,i=n%4,j=Math.floor(n/4)%12,site='showpub'+(i+j)%6
     const filled=rand()>.12,visible=rand()<(.48+i*.075),clicked=visible&&rand()<(.055+j*.007)
     const date='DATE_SUB(NOW(3),INTERVAL '+(1800+Math.floor(rand()*27*86400))+' SECOND)'
     requests.push(`(SHA2('p1-show-${n}',256),'${site}','${site.toUpperCase()}_FEED',${filled?"(SELECT id FROM campaigns WHERE requestId='p1-sample-"+i+'-'+j+"')":"NULL"},'演示历史','showadv${i}','${site}',${70+((i+j)%6)*3},1,${j%2?360000:12500},${filled?(clicked?3:visible?2:1):0},${date})`)
   }
   sql.push('INSERT INTO sim_requests(token_hash,site,slot,campaign,reason,payer,payee,share_pct,share_version,unit_cost,stage,created) VALUES '+requests.join(',')+';')
 }
 const fields='token_hash,site,slot,campaign,reason,payer,payee,share_pct,share_version,unit_cost,created'
 sql.push('INSERT INTO requests('+fields+') SELECT '+fields+' FROM sim_requests;')
 for(const [i,kind] of ['DISPLAY','VIEWABLE','CLICK'].entries())sql.push("INSERT INTO events(request_id,kind,created) SELECT r.id,'"+kind+"',r.created+INTERVAL "+(i*2)+" SECOND FROM requests r JOIN sim_requests s ON s.token_hash=r.token_hash WHERE s.stage>"+i+";")
 sql.push(`INSERT INTO ledger(request_id,campaign,site,kind,amount,income,fee,created)
 SELECT r.id,c.id,r.site,e.kind,r.unit_cost,r.unit_cost*r.share_pct DIV 100,r.unit_cost-(r.unit_cost*r.share_pct DIV 100),e.created
 FROM requests r JOIN campaigns c ON c.id=r.campaign JOIN events e ON e.request_id=r.id AND e.kind=IF(c.mode='CPC','CLICK','VIEWABLE')
 JOIN sim_requests s ON s.token_hash=r.token_hash WHERE s.stage>0;
 UPDATE campaigns c SET spent=(SELECT COALESCE(SUM(l.amount),0) FROM ledger l WHERE l.campaign=c.id) WHERE c.requestId LIKE 'p1-sample-%' AND c.advertiser REGEXP '^showadv[0-3]$';
 UPDATE members m SET balance=balance-(SELECT COALESCE(SUM(c.spent),0) FROM campaigns c WHERE c.advertiser=m.site) WHERE site REGEXP '^showadv[0-3]$';
 UPDATE members m SET balance=(SELECT COALESCE(SUM(l.income),0) FROM ledger l WHERE l.site=m.site) WHERE site REGEXP '^showpub[0-5]$';`)
 return sql
}
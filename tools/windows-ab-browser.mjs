// Edge is the external test driver. Its extra trust and the Node trust are process-local.
import {connectAcceptance,qaClient} from './v4-connect.mjs'
import {edgePath} from './infra.mjs'
import {chromium} from 'playwright-core'
import {X509Certificate,createHash,randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import dns from 'node:dns'
dns.setDefaultResultOrder('ipv4first')
const root=path.resolve(process.argv[2])
assert(path.dirname(root)===path.resolve('.runtime')&&/^ws-ab-[a-z0-9]{3,14}$/.test(path.basename(root)))
const a=path.join(root,'A/ads/private'),b=path.join(root,'B/AdEco-runtime')
assert.equal(process.execPath.toLowerCase(),path.join(b,'node-4263b6f719b2/node.exe').toLowerCase())
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
const state=read(path.join(a,'state.json')),cfg=state.config
assert(state.installed&&state.bind==='127.0.0.1'&&cfg.publicOrigin==='https://127.0.0.1:18443'&&cfg.origins.mall==='https://localhost:18444')
const kit=fs.readdirSync(root).filter(n=>/^partner-[a-z0-9_-]+$/i.test(n)&&fs.existsSync(path.join(root,n,'results.json'))&&read(path.join(root,n,'results.json')).at(-1).stage==='local Windows A/B partner acceptance'&&read(path.join(root,n,'results.json')).at(-1).status==='PASS').at(-1)
assert(kit,'先下载并验证发布商工具包')
const publisher=path.join(root,kit,'publisher')
const ads=fs.readFileSync(path.join(a,'site-public.cer')),mall=fs.readFileSync(path.join(root,'B/mall/private/site-public.cer'))
// Complete the public portion without simulating a valid ownership receipt in the database.
async function shopIntake(base,password,progress){
 const admin=qaClient(base),publicUser=qaClient(base)
 const nonce=randomUUID().replaceAll('-','').slice(0,8), username='ab_'+nonce
 const profile={username,password,site:'s'+nonce,name:'独立试听馆',contact:'QA / contact@example.org',origin:'https://s'+nonce+'.example.org:8448',sample:'/products/101',privacy:'/privacy'}
 const invite={username,contact:profile.contact,ticket:'QA-'+nonce,verified:true}
 await admin('login',{username:'admin',password})
 await publicUser('console/commerce-invite',invite,401)
 const api=(body,expect)=>publicUser('console/commerce-intake',body,expect)
 await api({...profile,action:'save'},400)
 const getCode=async()=>(await admin('console/commerce-invite',invite)).verification
 const old=await getCode(),verification=await getCode()
 await api({...profile,action:'save',verification:old},400)
 await api({...profile,action:'save',contact:'other@example.org',verification},400)
 const draft=await api({...profile,action:'save',verification})
 assert.equal(draft.status,'DRAFT')
 const receipt=draft.receipt
 assert(receipt&&!JSON.stringify(draft).includes(verification))
 progress('电商申请要求核验联系方式，旧码、错误联系人和未登录发码均被拒绝')
 const form={...profile,receipt,action:'submit',revision:draft.revision}
 await api({...form,origin:'https://127.0.0.1:8448'},400)
 const sent=await api(form)
 assert(sent.challenge&&sent.challenge!==receipt)
 await api({action:'track',receipt:sent.challenge},404)
 const review={id:sent.id,site:sent.site,revision:sent.revision,verified:true}
 await admin('console/commerce-review',{...review,status:'APPROVED'},400)
 await admin('console/commerce-review',{...review,status:'RETURNED',reason:'请重新核实商品页',focus:'sample'})
 const retry=await api({action:'track',receipt})
 assert.equal(retry.status,'RETURNED')
 const next=await api({...form,revision:retry.revision})
 assert.equal(next.status,'PENDING')
 assert.equal((await api({action:'withdraw',receipt,revision:next.revision})).status,'WITHDRAWN')
 progress('电商草稿、提交、退回、重提、撤回，禁止回环地址、错用回执和未经归属验证的审批')
}
if(!process.argv[3]){
 const dir=fs.mkdtempSync(path.join(root,'B/temp/ui-'))
 const key=path.join(b,'jdk-206e1fff36e6/bin/keytool.exe'),env={...process.env,FIXTURE_PASS:randomUUID()}
 const run=(...args)=>{
   const r=spawnSync(key,[...args,'-keystore','partner.p12','-storetype','PKCS12','-storepass:env','FIXTURE_PASS','-alias','blog'],{cwd:dir,env,windowsHide:true})
   assert.equal(r.status,0)
 }
 run('-genkeypair','-keyalg','EC','-dname','CN=localhost','-validity','2','-ext','SAN=dns:localhost')
 run('-exportcert','-rfc','-file','partner.pem')
 env.NODE_EXTRA_CA_CERTS=path.join(dir,'peers.pem')
 fs.writeFileSync(env.NODE_EXTRA_CA_CERTS,[ads,fs.readFileSync(path.join(dir,'partner.pem'))].map(v=>new X509Certificate(v).toString()).join('\n'))
 const r=spawnSync(process.execPath,[process.argv[1],root,path.basename(dir)],{env,windowsHide:true,stdio:'inherit'})
 process.exitCode=r.status??1
}else{
 assert(/^ui-[a-z0-9]{6}$/i.test(process.argv[3]))
 const dir=path.join(root,'B/temp',process.argv[3])
 const tls={pfx:fs.readFileSync(path.join(dir,'partner.p12')),passphrase:process.env.FIXTURE_PASS}
 const allowed=[ads,mall,fs.readFileSync(path.join(dir,'partner.pem'))].map(pem=>createHash('sha256').update(new X509Certificate(pem).publicKey.export({type:'spki',format:'der'})).digest('base64'))
 const sql=q=>{
   assert(q==='SELECT DATABASE()'||/^SELECT COUNT\(\*\) FROM ledger WHERE site='[a-z][a-z0-9_]{1,11}'$/.test(q))
   const cli=path.join(root,'A/AdEco-runtime/mysql-e799c423e1df/bin/mysql.exe')
   const r=spawnSync(cli,['--no-defaults','--protocol=TCP','-h127.0.0.1','-P'+cfg.mysqlPort,'-uroot','--connect-timeout=4','-BN','eco_v4_ads'],{input:'SELECT @@server_uuid;\n'+q+';\n',encoding:'utf8',env:{...process.env,MYSQL_PWD:state.root},windowsHide:true})
   assert.equal(r.status,0)
   const [uuid,row]=r.stdout.trim().split(/\r?\n/)
   assert(uuid&&fs.readFileSync(path.join(a,'data/auto.cnf'),'utf8').includes(uuid))
   return row
 }
 const browser=await chromium.launch({executablePath:edgePath(),headless:true,args:['--ignore-certificate-errors-spki-list='+allowed.join(','),'--no-proxy-server']})
 const progress=s=>console.log('PASS',s)
 const password=state.accounts.find(u=>u.user==='admin').password
 try{
   await shopIntake(cfg.publicOrigin+'/ads',password,progress)
   await connectAcceptance({base:cfg.publicOrigin+'/ads',password,browser,sql,out:dir,deployed:{publisher,tls,progress}})
   for(const name of ['partner-guide','partner-guide-mobile','widget-mobile','web-publisher-mobile','web-install','web-install-mobile','web-receipts'])fs.copyFileSync(path.join(dir,name+'.png'),path.join(root,'proof',name+'.png'))
   progress('HTTPS 发布商与聚量、商城完成浏览器联测')
 }finally{await browser.close()}
}

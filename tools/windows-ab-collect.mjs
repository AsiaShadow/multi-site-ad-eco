// Collect only pass markers, file hashes, public certificate details and public test screenshots.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import net from 'node:net'
const base=path.resolve(process.argv[2])
assert(path.dirname(base)===path.resolve('.runtime')&&/^ws-ab-[a-z0-9]{3,14}$/.test(path.basename(base)))
const proof=path.join(base,'proof')
const decode=p=>{const bytes=fs.readFileSync(p);return bytes.toString(bytes[0]===255?'utf16le':'utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/)}
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
const log=n=>decode(path.join(proof,n+'.log'))
const pass=n=>log(n).filter(l=>l.startsWith('PASS '))
const actions=['A','B'].flatMap(side=>log(side+'-actions').filter(l=>l.includes(' PASS '))).sort()
const trust=read(path.join(proof,'trust.json')),after=read(path.join(proof,'trust-after.json'))
assert(after.some(t=>t.name.includes('survived restart')))
const kits=fs.readdirSync(base).filter(n=>/^partner-[a-z0-9_-]+$/i.test(n)&&fs.existsSync(path.join(base,n,'results.json')))
const partner=kits.map(n=>read(path.join(base,n,'results.json'))).find(list=>list.at(-1).stage==='local Windows A/B partner acceptance'&&list.every(r=>r.status==='PASS'))
assert(partner)
const closed=[]
const checks=async port=>new Promise((yes,no)=>{
 const s=net.connect(port,'127.0.0.1')
 s.on('connect',()=>{s.destroy();no(Error('port still open '+port))})
 s.on('error',e=>e.code==='ECONNREFUSED'?yes():no(e))
})
for(const id of ['ads','mall','news','reels']){
 const side=id==='ads'?'A':'B',dir=path.join(base,side,id),s=read(path.join(dir,'private/state.json'))
 assert.equal(s.bind,'127.0.0.1')
 for(const op of ['deploy','stop','status','start','again'])assert(actions.some(l=>l.includes('PASS '+id+' '+op+' ')),id+' '+op)
 for(const op of ['status','stop'])assert(actions.filter(l=>l.includes('PASS '+id+' '+op+' ')).length>=2,id+' '+op+' repeat')
 for(const port of [s.config.mysqlPort,s.config.port,s.shutdownPort,Number(new URL(s.config.publicOrigin).port)]){
   closed.push(port)
 }
}
await Promise.all(closed.map(checks))
const versions={node:'Node.js 22.24.0',jdk:'Microsoft JDK 21.0.13.1',tomcat:'Tomcat 11.0.30',mysql:'MySQL 9.6.0'}
const deps=[]
for(const [name,label] of Object.entries(versions)){
 const records=['A','B'].map(id=>{
  const row=actions.find(l=>l.includes('PASS '+id+' '+name+' freshly downloaded '))
  const [,size,hash]=row.match(/(\d+) bytes ([0-9a-f]{64})$/)
  return {size:Number(size),hash,end:row.split(' ')[0]}
 })
 assert(records[0].hash===records[1].hash)
 deps.push({name:label,records})
}
const paired=fs.existsSync(path.join(base,'A/ads/paired-install.json'))
const fresh=['A','B'].map(id=>decode(path.join(base,'..',(paired?(path.basename(base)==='ws-ab-pair02'?'pair2-':'pair-'):'')+id+'-fresh-cold.log')).filter(l=>/^(下载 |SHA-256 |正在等待 Windows )/.test(l)))
const logs=Object.fromEntries(['inventory','commerce-https','smoke','smoke-after','browser','outage'].map(k=>[k,pass(k)]))
assert(logs.smoke.some(l=>l.includes('created isolated partner')))
assert(logs['smoke-after'].some(l=>l.includes('retained partner')))
assert(logs.browser.some(l=>l.includes('完成浏览器联测')))
assert(logs.outage.length===4&&logs['commerce-https'].length)
if(paired){
  assert(trust.some(t=>t.name.includes('automatically trusts')))
  assert(fresh.every(group=>group.filter(l=>l.startsWith('下载 ')).length===4))
  logs.pair=pass('pair-audit').concat(pass('mismatch'),pass('gui'))
  if(path.basename(base)==='ws-ab-pair02'){
    const extra=path.resolve('.runtime/ws-ab-pair03/proof')
    const commands=decode(path.join(extra,'ports.log'))
    const tls=read(path.join(extra,'trust.json'))
    const smoke=decode(path.join(extra,'smoke.log')).filter(l=>l.startsWith('PASS '))
    for(const site of ['ads','mall','news','reels'])for(const step of ['deploy','status','stop'])assert(commands.some(l=>l.includes('PASS '+site+' '+step)))
    assert(tls.some(t=>t.name.startsWith('A automatically trusts')))
    assert(smoke.some(l=>l.includes('browser trusts only Ads')))
    logs.ports=commands.concat(tls.map(t=>t.name+' '+t.detail),smoke)
  }
  assert(logs.pair.length>=10)
  assert(!fs.existsSync(path.join(base,'A/ads/private/transfer'))&&!fs.existsSync(path.join(base,'B/transfer')))
}
const data={paired,actions,trust,after,partner,deps,fresh,closed,logs,checked:new Date().toISOString()}
const clean=JSON.stringify(data,null,2)
assert(!/SESSION_ads=|ECO_KEY=|Bearer |Demo@|BEGIN PRIVATE KEY|password[=:]|\\private\\/i.test(clean))
const dest=path.resolve('test-results','ab-'+path.basename(base))
fs.mkdirSync(dest,{recursive:true})
fs.writeFileSync(path.join(dest,'checks.json'),clean)
if(paired)fs.copyFileSync(path.join(base,'actual.png'),path.join(dest,'generator.png'))
for(const name of ['catalog-demo','report-demo','partner-guide','partner-guide-mobile','widget-mobile']){
 const f=name+'.png'
 fs.copyFileSync(path.join(name.endsWith('demo')?base:proof,f),path.join(dest,f))
}
console.log('PASS',closed.length,'closed ports',partner.length,'partner checks',logs.smoke.filter(l=>l.includes('demo login')).length,'logins')

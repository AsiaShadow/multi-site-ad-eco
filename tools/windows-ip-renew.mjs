// Exercises the real bundled client, the local Pebble CA, and Tomcat reloads. Never connects off-machine.
import path from 'node:path'
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import net from 'node:net'
import https from 'node:https'
import {once} from 'node:events'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
const base=path.resolve(process.argv[2]),read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
assert(path.dirname(base)===path.resolve('.runtime')&&/^ws-ab-tls\d+$/.test(path.basename(base)))
const ca=fs.readFileSync(path.resolve('.runtime/acme-fixture/root.crt'))
function get(site,port){
  return new Promise((resolve,reject)=>{
    const r=https.get('https://127.0.0.1:'+port+'/'+site+'/health',{agent:false,ca,rejectUnauthorized:true,signal:AbortSignal.timeout(7000)},res=>{
      let body=''
      const identity=res.socket.getPeerCertificate().fingerprint256
      res.on('data',d=>body+=d).once('end',()=>{
        try{
          const response=JSON.parse(body)
          assert(res.statusCode===200&&response.site===site&&response.database==='ok')
          resolve({site,identity,platform:response.platform})
        }catch(e){reject(e)}
      })
    })
    r.once('error',reject)
  })
}
const dirs={A:[['ads',18443]],B:[['mall',18444],['news',18445],['reels',18446]]}
// The actual issuer runs synchronously in a separate process from Tomcat. Keep the
// 7-second health checks on an independent event loop, including during slow orders.
if(!isMainThread){
  assert(['A','B'].includes(workerData.letter))
  const home=path.join(base,workerData.letter,dirs[workerData.letter][0][0])
  const pair=read(path.join(home,'paired-install.json'))
  assert.equal(pair.tlsMode,'loopback-acme')
  const {ensure}=await import(pathToFileURL(path.join(home,'windows/acme.mjs')))
  const result=await ensure(pair,'renew',workerData.clock)
  parentPort.postMessage(result.cert.fingerprint256)
}else for(const [letter,apps] of Object.entries(dirs)){
  const host=path.join(base,letter),lead=apps[0][0],app=path.join(host,lead)
  const pair=read(path.join(app,'paired-install.json'))
  assert(pair.tlsMode==='loopback-acme'&&Object.values(pair.origins||{ads:pair.join.ads,b:pair.join.publicOrigin}).every(v=>new URL(v).hostname==='127.0.0.1'))
  const {ensure,examine}=await import(pathToFileURL(path.join(app,'windows/acme.mjs')))
  const active=path.join(host,'AdEco-tls/active.p12')
  const before=fs.readFileSync(active)
  const first=await ensure(pair,'status')
  const ping=()=>Promise.all(apps.map(v=>get(...v)))
  assert((await ping()).every(v=>v.identity===first.cert.fingerprint256))
  const [renewed,...other]=await Promise.all([ensure(pair,'renew'),...apps.slice(1).map(async ([name])=>{
    const mod=await import(pathToFileURL(path.join(host,name,'windows/acme.mjs')))
    return mod.ensure(read(path.join(host,name,'paired-install.json')),'timer')
  })])
  assert(other.every(c=>c.cert.fingerprint256===first.cert.fingerprint256))
  assert.equal(renewed.cert.fingerprint256,first.cert.fingerprint256)
  console.log('PASS',letter,'one certificate over all listeners; not-due check did not reissue')
  await assert.rejects(examine(before,first.pass,'127.0.0.2',ca))
  await assert.rejects(examine(before,first.pass,'127.0.0.1',[]))
  await assert.rejects(examine(before,'bad','127.0.0.1',ca))
  await assert.rejects(examine(Buffer.from('bad package'),first.pass,'127.0.0.1',ca))
  assert.deepEqual(before,fs.readFileSync(active))
  console.log('PASS',letter,'wrong IP, non-trusted CA, wrong password and corrupted PFX rejected before activation')
  const clock=Date.parse(first.cert.validTo)-74*3600000
  const challenge=letter==='A'?15002:15001
  const busy=net.createServer(s=>s.destroy()).listen(challenge,'127.0.0.1')
  await once(busy,'listening')
  try{
    // A prior interrupted run may still be in backoff. A manual check retries even then.
    await assert.rejects(ensure(pair,first.warning?'renew':'timer',clock),/ACME/)
    assert.equal(await ensure(pair,'timer',clock),undefined)
    console.log('PASS',letter,'scheduled retry backoff after failed validation')
    assert.deepEqual(before,fs.readFileSync(active))
    assert((await ping()).every(v=>v.identity===first.cert.fingerprint256))
    console.log('PASS',letter,'challenge port busy: existing certificate and HTTPS service unaffected')
  }finally{busy.close()}
  let count=0,complete=false
  const verify=(async()=>{
    while(!complete){
      await ping()
      count++
      await delay(800)
    }
  })()
  let newCert
  try{
    const order=new Worker(new URL(import.meta.url),{workerData:{clock,letter},argv:[base]})
    const fingerprint=await new Promise((resolve,reject)=>{
      order.once('message',resolve)
      order.once('error',reject)
      order.once('exit',code=>reject(Error('Order ended without a certificate, code '+code)))
    })
    newCert=await ensure(pair,'status')
    assert.equal(newCert.cert.fingerprint256,fingerprint)
    assert(newCert.cert.fingerprint256!==first.cert.fingerprint256)
    assert.deepEqual(before,fs.readFileSync(path.join(host,'AdEco-tls/previous.p12')))
    for(let i=0;i<34;i++){
      if((await ping()).every(row=>row.identity===newCert.cert.fingerprint256))break
      await delay(750)
    }
    const after=await ping()
    assert(after.every(r=>r.identity===newCert.cert.fingerprint256&&(letter==='A'||r.platform==='ok')),JSON.stringify(after))
  }finally{complete=true;await verify}
  console.log('PASS',letter,letter==='A'?'HTTP-01':'TLS-ALPN-01','real CA test order at simulated renewal threshold, live swap on '+apps.length+' listeners, healthy HTTPS samples '+count)
}

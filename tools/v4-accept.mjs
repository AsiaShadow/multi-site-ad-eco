// Local QA only. Do not accept a server address from command line or the environment.
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {chromium} from 'playwright-core'
import {edgePath,ready,sandbox} from './infra.mjs'
import {commerceAcceptance} from './v4-commerce.mjs'
import {privacyAcceptance} from './v4-privacy.mjs'
import {integrityAcceptance} from './v4-integrity.mjs'
const base=sandbox+'/ads',password='Demo@2026',out='test-results/v4-'+Date.now()
const keys=JSON.parse(fs.readFileSync('.runtime/qa-keys.json'))
const bin=path.join(process.env.ECO_MYSQL||'C:/Program Files/MySQL/MySQL Server 9.6','bin','mysql.exe')
const sql=(q,site='ads')=>{
 assert(['ads','news','mall','reels'].includes(site))
 const db='eco_qa_'+site
 const a=spawnSync(bin,['--no-defaults','--protocol=TCP','-h127.0.0.1','-P18336','-u'+db,'--default-character-set=utf8mb4','-BN',db],{encoding:'utf8',windowsHide:true,input:q,env:{...process.env,MYSQL_PWD:keys[site].password}})
 if(a.status!==0)throw Error(a.stderr||a.error)
 return a.stdout.trim()
}
fs.mkdirSync(out,{recursive:true})
console.log(out)
const results=[]
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function report(){
 fs.writeFileSync(out+'/report.json',JSON.stringify(results,null,2))
 const shots=fs.readdirSync(out).filter(n=>/^[\w.-]+\.(png|jpeg|jpg)$/i.test(n))
 const cards=results.map(r=>'<article><span class="'+(r.ok?'ok':'fail')+'">'+(r.ok?'通过':'失败')+'</span><strong>'+escape(r.title)+'</strong><p>'+escape(r.info)+'</p></article>').join('')
 fs.writeFileSync(out+'/report.html','<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>聚量智投 · V4.0 接入简化版专项验收</title><style>*{box-sizing:border-box}body{background:#eef3fa;color:#1b3458;font:16px/1.7 "Microsoft YaHei",sans-serif;max-width:1050px;padding:20px;margin:auto}article{border-radius:13px;padding:20px;background:white;margin:12px 0}span{font-size:14px;margin-right:16px;padding:4px 11px;border-radius:6px}.ok{background:#d5faec;color:#036b54}.fail{background:#ffebeb;color:#a1252e}p{overflow-wrap:anywhere;color:#415c7a;white-space:pre-wrap}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}a{color:#1659bc;overflow-wrap:anywhere}img{width:100%;aspect-ratio:1.25;object-fit:cover;object-position:top;display:block;border-radius:10px}</style><header>聚量智投　/　V4.0　·　隔离测试库</header><h1>接入简化版专项验收</h1><p>已执行 '+results.length+' 组，通过 '+results.filter(r=>r.ok).length+' 组。仅记录本轮实际运行的专项。截图可点击放大。</p>'+cards+'<section>'+shots.map(n=>'<a href="'+n+'"><img src="'+n+'" alt="'+n+'">'+n+'</a>').join('')+'</section></html>')
}
await ready(sandbox)
const browser=await chromium.launch({executablePath:edgePath(),headless:true})
const run=async(title,fn)=>{
 try{const result=await fn({base,password,sql,browser,out,keys})
 const info=typeof result==='string'?result:'所有断言通过'
 results.push({title,ok:true,info});console.log('PASS',title,info)}
 catch(e){const info=e.stack.replace(/[A-Fa-f0-9]{30,}/g,'[已隐藏]').slice(0,800);results.push({title,ok:false,info});console.log('FAIL',title,info);process.exitCode=1}
 report()
}
try{
 const only=process.argv[2]
 const jobs=[
 ['contract','1.1–1.3 / 3.1　统一契约、能力与字段检查',async ctx=>(await import('./v4-protocol.mjs')).protocolAcceptance(ctx)],
 ['commerce','2.1–2.4　自主入驻、认领、首投向导',commerceAcceptance],
 ['privacy','3.2–3.4　分项授权、撤回与删除',privacyAcceptance],
 ['integrity','4.1–4.3 / 5.1　证据、并发去重、待核隔离',integrityAcceptance],
 ['media','媒体交互　说明、关闭和点击隔离',async ctx=>(await import('./v4-protocol.mjs')).mediaAcceptance(ctx)],
 ['migration','6.1 / 6.2 / 6.4　迁移对照与站点回退',async ctx=>(await import('./v4-protocol.mjs')).migrationAcceptance(ctx)],
 ['connect','1.4 / 6.3　第三方独立样站全流程',async ctx=>(await import('./v4-connect.mjs')).connectAcceptance(ctx)],
 ['evidence','4.4 / 5.2 / 5.3　归因补判、版本复核与分角色对账',async ctx=>(await import('./v4-evidence.mjs')).evidenceAcceptance(ctx)],
 ['rules','5.4　计费规则观察、隔离回放与回退',async ctx=>(await import('./v4-rules.mjs')).rulesAcceptance(ctx)],
 ['web','极简投放　来源校验、并发防刷、异常流量与可见性',async ctx=>(await import('./v4-web.mjs')).webAcceptance(ctx)]
 ]
 for(const [key,title,fn] of jobs)if(!only||only.split(',').includes(key))await run(title,fn)
 assert(results.length,'未选择有效测试组')
}finally{await browser.close();console.log(out+'/report.html')}

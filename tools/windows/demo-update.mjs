// Offline-distributed maintenance tool for an already running Windows classroom instance.
// All changes are scoped to the installer's original, unchanged account records.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {isDeepStrictEqual} from 'node:util'
import {checkAccounts,demoAccount,demoPassword,loginText,passwordHash,roles} from './demo-users.mjs'

const [action,root,mysql,confirmation]=process.argv.slice(2)
const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
function atomic(file,contents){
  const tmp=file+'.'+randomBytes(8).toString('hex')+'.new'
  fs.writeFileSync(tmp,contents,{flag:'wx'})
  fs.renameSync(tmp,file)
}
const save=(file,value)=>atomic(file,JSON.stringify(value,null,2)+'\n')
function run(){
  assert(['apply','rollback'].includes(action),'更新操作不正确')
  const site=path.basename(root),local=path.join(root,'private')
  const stateFile=path.join(local,'state.json'),backup=path.join(local,'demo-accounts-backup.json')
  const state=read(stateFile),cfg=state.config
  assert(Object.hasOwn(roles,site)&&read(path.join(root,'role.json')).site===site&&
    state.site===site&&state.version===1&&state.installed===true,'只支持已完成一键部署的 V3.0 站点')
  assert(isDeepStrictEqual(read(path.join(root,'config.json')),cfg)&&cfg.prefix==='eco_v3_'&&
    Number.isInteger(cfg.mysqlPort)&&cfg.mysqlPort>0&&cfg.mysqlPort<=65535,'安装配置不匹配，停止操作')
  assert(action==='rollback'||state.bind==='127.0.0.1'||confirmation==='DEMO','未确认受控演示，已取消')
  checkAccounts(site,state.accounts)
  const db=cfg.prefix+site
  function sql(input){
    const r=spawnSync(mysql,['--no-defaults','--protocol=TCP','-h127.0.0.1','-P'+cfg.mysqlPort,
      '-u'+db,'--connect-timeout=4','-BN','--default-character-set=utf8mb4',db],
    {input,encoding:'utf8',windowsHide:true,timeout:30000,env:{...process.env,MYSQL_PWD:state.db}})
    assert(r.status===0,'本站数据库操作未完成。请先运行 01_启动网站.cmd，检查状态后重试')
    return r.stdout.trim()
  }
  const uuid=fs.readFileSync(path.join(local,'data','auto.cnf'),'utf8').match(/server-uuid\s*=\s*([a-f0-9-]+)/i)?.[1]
  assert(uuid&&sql('SELECT @@server_uuid,@@port')===uuid+'\t'+cfg.mysqlPort,'数据库不是当前站点的实例')
  const saved=fs.existsSync(backup)
  if(!saved&&state.accounts.every(a=>a.password===demoPassword)){
    console.log(site+'  已是新版演示安装，没有需要更新或还原的旧密码。')
    return
  }
  assert(saved||action==='apply','没有本工具创建的备份，无需还原')
  const plan=saved?read(backup):{site,uuid,before:state.accounts,after:state.accounts.map(demoAccount)}
  assert(plan.site===site&&plan.uuid===uuid,'备份与本站数据库不匹配')
  checkAccounts(site,plan.before)
  checkAccounts(site,plan.after)
  assert(plan.before.every((a,i)=>a.id===plan.after[i].id&&a.user===plan.after[i].user&&
    /^[0-9a-f]{32}$/.test(a.password)&&plan.after[i].password===demoPassword)&&
    (isDeepStrictEqual(state.accounts,plan.before)||isDeepStrictEqual(state.accounts,plan.after)),
    '初始账号记录已更改，为保护自设密码已停止')
  const [source,target]=action==='apply'?[plan.before,plan.after]:[plan.after,plan.before]
  // Validate id, username, role AND the prior credential. A new registration cannot enter the list.
  const rows=list=>list.map(a=>({...a,hash:passwordHash(a)}))
  const from=rows(source),to=rows(target),ids=to.map(a=>a.id).join(',')
  const where=items=>items.map(a=>"(id="+a.id+" AND BINARY username='"+a.user+"' AND BINARY role='"+
    roles[site][a.user]+"' AND salt='"+a.salt+"' AND pass='"+a.hash+"')").join(' OR ')
  const complete=items=>Number(sql('SELECT COUNT(*) FROM users WHERE '+where(items)))===items.length
  if(!complete(to)){
    assert(complete(from),'账号、角色或密码有手动改动，已停止，未重置任何账号')
    if(!saved)save(backup,plan)
    const set=key=>'CASE id '+to.map(a=>"WHEN "+a.id+" THEN '"+a[key]+"'").join(' ')+' END'
    // Recheck under row locks. The batch either updates all known accounts or leaves them untouched.
    const result=sql([
      'START TRANSACTION',
      'SELECT id FROM users WHERE id IN ('+ids+') FOR UPDATE',
      'SELECT COUNT(*) INTO @n FROM users WHERE '+where(from),
      'UPDATE users SET salt='+set('salt')+',pass='+set('hash')+' WHERE @n='+to.length+' AND id IN ('+ids+')',
      'DELETE FROM devices WHERE @n='+to.length+' AND uid IN ('+ids+')',
      'COMMIT','SELECT @n'
    ].join(';\n')+';')
    assert(Number(result.split(/\s+/).at(-1))===to.length&&complete(to),'账号状态改变，请检查后重试')
  }
  // Rerunning after an interrupted file write is safe even if the DB transaction already committed.
  if(!isDeepStrictEqual(state.accounts,target))save(stateFile,{...state,accounts:target})
  atomic(path.join(local,'login.txt'),loginText(site,target))
  console.log(site+'  '+target.length+' 个预置账号'+(action==='apply'?'已使用统一演示密码':'已恢复更新前的初始密码')+'。请查看本站 private\\login.txt。')
}
try{run()}catch(error){
  console.error(error instanceof assert.AssertionError?error.message:'读取或保存失败。请用原部署账户检查 private 目录和磁盘空间，再运行同一操作。')
  process.exitCode=1
}

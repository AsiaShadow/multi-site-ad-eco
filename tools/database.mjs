import {initialize} from './schema.mjs'
import {mkdir} from './project-paths.mjs'
// Project-only MySQL instance, independent of the machine's installed service.
import fs from 'node:fs'
import path from 'node:path'
import {randomBytes,pbkdf2Sync} from 'node:crypto'
import {spawn,spawnSync} from 'node:child_process'
import net from 'node:net'
const cfg=path.resolve('.runtime')
mkdir(cfg)
const bin=path.join(process.env.ECO_MYSQL||'C:/Program Files/MySQL/MySQL Server 9.6','bin')
const dbpath=path.join(cfg,'data'), port=18336
const rand=()=>randomBytes(32).toString('hex')
const sites=['ads','mall','news','reels']
const credentials=path.join(cfg,'private.json')
if(!fs.existsSync(credentials)){
  const keys={root:rand(),sites:{}}
  for(const site of sites)keys.sites[site]={password:rand(),key:rand()}
  fs.writeFileSync(credentials,JSON.stringify(keys),{mode:0o600})
}
const keys=JSON.parse(fs.readFileSync(credentials))
const qa=process.argv.includes('qa')
const prefix=qa?'eco_qa_':'eco_'
const qaFile=path.join(cfg,'qa-keys.json')
if(qa&&!fs.existsSync(qaFile))fs.writeFileSync(qaFile,JSON.stringify(Object.fromEntries(sites.map(s=>[s,{password:rand(),key:rand()}]))),{mode:0o600})
const settings=qa?JSON.parse(fs.readFileSync(qaFile)):keys.sites
function sql(input,pass=keys.root,db=''){
  const args=['--no-defaults','--protocol=TCP','-h127.0.0.1','-P'+port,'-uroot','--default-character-set=utf8mb4','--batch','--skip-column-names']
  if(db) args.push(db)
  const r=spawnSync(path.join(bin,'mysql.exe'),args,{input,env:{...process.env,MYSQL_PWD:pass},windowsHide:true,encoding:'utf8'})
  if(r.status!==0)throw Error(r.stderr||String(r.error))
  return r.stdout.trim()
}
const alive=()=>new Promise(resolve=>{
 const s=net.createConnection(port,'127.0.0.1')
 s.on('connect',()=>{s.destroy();resolve(true)}).on('error',()=>resolve(false))
})
if(!await alive()){
 const exe=path.join(bin,'mysqld.exe')
 // The Windows monitor relaunches mysqld with a truncated path on some non-ASCII workspaces.
 const basedir=path.dirname(bin)===path.join(cfg,'bin','mysql')?'./bin/mysql':path.dirname(bin)
 const args=['--no-defaults','--no-monitor','--basedir='+basedir,'--datadir=./data','--port='+port,'--mysqlx=OFF','--bind-address=127.0.0.1','--secure-file-priv=NULL','--skip-log-bin','--innodb-buffer-pool-size=80M','--log-error=../mysql.log']
 const init=path.join(cfg,'bootstrap.sql')
 if(!fs.existsSync(path.join(dbpath,'mysql'))){
    fs.writeFileSync(init,"ALTER USER 'root'@'localhost' IDENTIFIED BY '"+keys.root+"';\n",{mode:0o600})
    const r=spawnSync(exe,[...args,'--initialize-insecure'],{cwd:cfg,windowsHide:true,stdio:'inherit'})
    if(r.status!==0)throw Error('MySQL init failed. See .runtime/mysql.log '+(r.error||''))
 }
 if(fs.existsSync(init))args.push('--init-file=../bootstrap.sql')
 const log=fs.openSync(path.join(cfg,'mysql-start.log'),'a')
 const child=spawn(exe,args,{cwd:cfg,windowsHide:true,detached:true,stdio:['ignore',log,log]})
 fs.closeSync(log)
 child.unref()
 for(let i=0;i<150&&child.exitCode===null&&!await alive();i++)await new Promise(r=>setTimeout(r,400))
 if(!await alive())throw Error('请查看 .runtime/mysql.log 和 .runtime/mysql-start.log')
}
if(sql('SELECT @@port')!=='18336'||!fs.existsSync(path.join(dbpath,'auto.cnf'))||!fs.readFileSync(path.join(dbpath,'auto.cnf'),'utf8').includes(sql('SELECT @@server_uuid')))throw Error('Unexpected MySQL data directory')
initialize({cfg,qa,sites,prefix,settings,keys,rand,sql,demoPassword:'Demo@2026'})

// Offline Windows Server upgrade. build.py supplies the production lifecycle helpers.
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
// EXISTING_INSTANCE_CONTROL

const join=path.join, mkdir=dir=>fs.mkdirSync(dir,{recursive:true})
const app=join(run,'webapps',site),work=join(run,'work/Catalina/localhost',site)
const folder=join(local,'upgrade-v4'),current=join(folder,'current.json')
const checksum=join(root,'checksums.json'),payload=join(patch,'payload',site)
const descriptor=join(patch,'payload.json'),MiB=1048576
const suffix=()=>randomBytes(6).toString('hex')
const migrations=site==='ads'?['policy','commerce','privacy','integrity'].map(f=>'ads/v4-'+f+'.sql'):['common/activity.sql']
const primary=['members','products','news_articles','short_videos'][idx]
let expected, journal, snap, db
function regular(file){
  const stat=fs.lstatSync(file)
  assert(!stat.isSymbolicLink()&&(stat.isFile()||stat.isDirectory()),'拒绝链接或特殊文件 '+file)
  return stat
}
function safe(base,rel){
  assert(typeof rel==='string'&&rel&&!rel.includes(':')&&!rel.includes('\\')&&!rel.startsWith('/')&&
    rel.split('/').every(segment=>segment&&segment!=='.'&&segment!=='..'),'文件清单包含非法路径')
  let cur=base
  for(const part of rel.split('/')){
    cur=join(cur,part)
    if(exists(cur))regular(cur)
  }
  return cur
}
function each(base,fn,rel=''){
  const file=join(base,rel)
  if(regular(file).isDirectory()){
    for(const name of fs.readdirSync(file))each(base,fn,rel?rel+'/'+name:name)
  }else fn(file,rel)
}
function size(dir){
  let bytes=0
  if(exists(dir))each(dir,f=>{bytes+=fs.statSync(f).size})
  return bytes
}
function hash(file){
  assert(regular(file).isFile(),'应为文件 '+file)
  const h=createHash('sha256'),b=Buffer.allocUnsafe(MiB)
  const fd=fs.openSync(file,'r')
  try{
    for(let n;(n=fs.readSync(fd,b,0,b.length,null));)h.update(b.subarray(0,n))
    return h.digest('hex')
  }finally{fs.closeSync(fd)}
}
function verify(base,list){
  for(const [f,h] of Object.entries(list)){
    const file=safe(base,f)
    assert(exists(file)&&hash(file)===h,'文件不存在或摘要异常 '+f)
  }
}
function copy(from,to){
  assert(regular(from).isFile(),'备份文件类型不匹配')
  mkdir(path.dirname(to))
  fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL)
  const digest=hash(to)
  assert(hash(from)===digest,'副本校验失败 '+from)
  return digest
}
function copyDir(from,to){
  assert(regular(from).isDirectory(),'缺少目录 '+from)
  mkdir(to)
  for(const name of fs.readdirSync(from)){
    const f=join(from,name),dest=join(to,name)
    if(regular(f).isDirectory())copyDir(f,dest)
    else copy(f,dest)
  }
}
function move(from,to){
  for(const file of [from,to]){
    const rel=path.relative(root,file).split(path.sep).join('/')
    assert(safe(root,rel)===file,'拒绝操作站点范围外的路径')
  }
  assert(!exists(to),'拒绝覆盖归档 '+to)
  mkdir(path.dirname(to))
  fs.renameSync(from,to)
}
function setPhase(phase){
  save(current,{...journal,phase})
  journal.phase=phase
}
// The Windows ads install serves bundled catalogue images from /ads/mall/images/.
// These resources live beside the WAR in the V3 and V4 distributions.
function catalogueImages(dest,write){
  if(site!=='ads')return
  const missing=[]
  for(const [name,h] of Object.entries(expected.public)){
    const target=safe(dest,'mall/'+name)
    if(!exists(target))missing.push({name,h,target})
    else assert(hash(target)===h,'广告图片内容与发布包不符，保留现有文件 '+name)
  }
  if(!write){
    if(missing.length)log('发现 '+missing.length+' 张缺失的广告图片，请执行 A_upgrade_ads.cmd 补齐，不会重复迁移数据库。')
    return
  }
  for(const {name,target,h} of missing){
    assert(copy(safe(root,name),target)===h,'广告图片复制校验失败 '+name)
  }
  log('广告图片已核对 '+Object.keys(expected.public).length+' 张，本次补齐 '+missing.length+' 张。')
}
function sourceCheck(){
  assert(idx>=0&&site===process.argv[3]&&['check','apply','rollback'].includes(action),'站点名或操作不匹配')
  assert(release===undefined,'本工具仅适用原 V3.0 Windows Server 安装目录')
  assert(hash(descriptor)==='MANIFEST_DIGEST','升级清单校验失败')
  expected=read(descriptor)[site]
  safe(patch,'payload/'+site)
  verify(payload,expected.root)
  const sqlFiles=migrations.map(f=>fs.readFileSync(join(payload,f),'utf8'))
  assert(sqlFiles.every(s=>!/\b(?:DROP|REPLACE|TRUNCATE|GRANT|REVOKE|ALTER)\s+|DELETE\s+FROM/i.test(s)),'增量脚本异常')
  for(const f of ['private/run/webapps','private/run/conf/site.p12','private/run/conf/server.xml','private/data/auto.cnf',
    'private/state.json','private/site-public.cer','private/upgrade-v4/current.json','private/run/creator-media',
    'private/run/work/Catalina/localhost/'+site,'config.json','checksums.json'])safe(root,f)
  for(const f of Object.keys(expected.root))safe(root,f)
  state=read(stateFile)
  cfg=read(cfgFile)
  assert(state.installed===true&&state.version===1&&state.site===site&&!state.release&&
    isDeepStrictEqual(state.config,cfg)&&cfg.prefix==='eco_v3_','安装状态或原有站点配置不匹配')
  assert(new URL(cfg.publicOrigin).protocol==='https:'&&['0.0.0.0','127.0.0.1'].includes(state.bind),'本站 HTTPS 配置异常')
  const ports=[cfg.port,cfg.mysqlPort,externalPort(cfg.publicOrigin),state.shutdownPort]
  assert(new Set(ports).size===4&&ports.every(n=>Number.isInteger(n)&&n>0&&n<=65535),'端口配置异常')
  db=cfg.prefix+site
  checkCert(fs.readFileSync(pem),new URL(cfg.publicOrigin).hostname)
  for(const f of ['site.p12','server.xml',...(idx?['platform.jks']:[])])assert(regular(join(conf,f)).isFile(),'缺少原站证书或配置')
  const xml=fs.readFileSync(join(conf,'server.xml'),'utf8')
  assert(xml.includes('shutdown="'+state.shutdown+'"')&&xml.includes('port="'+state.shutdownPort+'"'),'Tomcat 停止端口或密钥不一致')
  const id=hash(join(data,'auto.cnf'))
  if(exists(current)){
    journal=read(current)
    assert(/^[a-f0-9]{12}$/.test(journal.id)&&journal.site===site&&journal.db===id&&
      ['applying','active','restoring','rolledBack'].includes(journal.phase),'备份记录与当前站点不匹配')
    snap=safe(folder,journal.id)
    assert(exists(snap),'备份目录不存在')
    log('已记录的状态 '+journal.phase+'，备份 '+snap)
  }
  const recovering=['applying','restoring'].includes(journal?.phase)
  if(recovering)assert(action==='rollback','上一次操作未完成，请先运行 02_rollback.cmd')
  if(!recovering&&action!=='rollback'){
    verify(root,read(checksum))
    verify(root,expected.public)
    log(role('verify'))
    const props=safe(app,'WEB-INF/runtime.properties')
    const text=fs.readFileSync(props,'utf8')
    assert(text.includes('jdbc=jdbc:mysql://127.0.0.1:'+cfg.mysqlPort+'/'+db+'?')&&
      text.includes('origin='+cfg.publicOrigin)&&text.includes('password='+state.db),'运行中的站点配置与原部署不一致')
    assert(exists(join(app,'index.html')),'缺少原站首页文件')
    if(journal?.phase==='active'){
      verify(root,expected.root)
      verify(app,expected.web)
      if(action==='check')catalogueImages(app,false)
    }
  }
  for(const file of [root,local,join(run,'webapps'),...new Set(Object.keys(expected.root).map(f=>path.dirname(join(root,f))))]){
    if(exists(file))fs.accessSync(file,fs.constants.W_OK|fs.constants.R_OK)
  }
  const total=size(app)+size(join(root,site+'.war'))
  const backup=size(data)+size(join(run,'creator-media'))+size(conf)+size(join(local,'transfer'))
  const need=512*MiB+total*2+(action==='rollback'||journal?.phase==='active'?0:backup)
  const disk=fs.statfsSync(root)
  assert(disk.bavail*disk.bsize>=need,'空间不足，至少需要 '+Math.ceil(need/MiB)+' MiB')
  log('站点、证书、安装配置、文件与空间检查通过。预计至少需要 '+Math.ceil(need/MiB)+' MiB。')
}
async function checkRunning(){
  const [dbUp,webUp]=await Promise.all([listening(cfg.mysqlPort),listening(externalPort(cfg.publicOrigin))])
  if(dbUp)dbVerified()
  if(!webUp){
    assert(!(await listening(cfg.port))&&!(await listening(state.shutdownPort)),'存在未完成启停的服务或端口冲突')
    log('站点当前未运行，升级或回滚后将自动启动。')
    return
  }
  if(action==='rollback')return // stop() still verifies the local server certificate and DB UUID.
  const info=await health()
  assert(dbUp&&await listening(state.shutdownPort),'原站数据库或停止端口不可用')
  assert(info.version===(journal?.phase==='active'?'4.0':'3.0'),'当前运行版本与升级记录不一致')
  log('当前版本 '+info.version+'，HTTPS 与数据库正常。'+(idx?' 聚量连接 '+info.platform:''))
}
function processExists(pid){
  // Signal zero checks process existence only. Never terminate a process forcibly.
  try{process.kill(pid,0);return true}
  catch(e){if(e.code==='ESRCH')return false;throw e}
}
async function stopForWrite(){
  // MySQL on Windows closes the TCP port before finishing its InnoDB shutdown.
  // The original --pid-file=../mysql.pid resolves to the role root on MySQL 9.6.
  const candidates=[root,local,data].map(d=>join(d,'mysql.pid'))
  let pid
  if(await listening(cfg.mysqlPort)){
    dbVerified()
    const files=candidates.filter(f=>exists(f))
    assert(files.length===1&&path.basename(sql('SELECT @@pid_file')).toLowerCase()==='mysql.pid',
      '无法确认原站 MySQL 进程标识，请先检查本站数据库状态')
    regular(files[0])
    pid=Number(fs.readFileSync(files[0],'utf8').trim())
    assert(Number.isSafeInteger(pid)&&pid>0&&processExists(pid),'原站 MySQL 进程信息不匹配')
  }
  await stop()
  for(let n=0;n<480;n++){
    if((!pid||!processExists(pid))&&!candidates.some(f=>exists(f))&&!exists(join(data,'ibtmp1'))){
      assert(!await listening(cfg.mysqlPort),'数据库端口被重新占用，已停止')
      return
    }
    await sleep(250)
  }
  throw Error('MySQL 退出超时，未强制结束进程或改写数据。请先检查实例状态')
}
function migrate(){
  dbVerified()
  const query=input=>execute(dbExe('mysql'),[...dbArguments(),'-BN','--default-character-set=utf8mb4',db],
    {input,env:{...serviceEnv,MYSQL_PWD:state.root},timeout:120000})
  const counts='SELECT (SELECT COUNT(*) FROM users),(SELECT COUNT(*) FROM '+primary+')'
  const before=query(counts)
  for(const f of migrations){
    log('执行增量脚本 '+f)
    const file=join(payload,f)
    assert(hash(file)===expected.root[f],'迁移文件校验失败')
    const source=fs.readFileSync(file,'utf8')
    query(source)
    for(const [,name] of source.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/gi))query('SELECT 1 FROM '+name+' LIMIT 0')
  }
  if(!idx)assert(query('SELECT COUNT(*) FROM policy_migrations WHERE version_no=400')==='1','策略迁移校验失败')
  assert(before===query(counts),'用户或站点主表记录数与迁移前不一致')
}

function backup(){
  log('开始冷备份 '+snap)
  const dest=join(snap,'before')
  const paths=['config.json','checksums.json',...Object.keys(expected.root),
    'private/state.json','private/login.txt','private/site-public.cer','private/run/conf','private/transfer',
    'private/data','private/run/creator-media','private/run/webapps/'+site]
  for(const name of paths){
    const src=safe(root,name)
    if(!exists(src))continue
    if(regular(src).isDirectory())copyDir(src,join(dest,name))
    else copy(src,join(dest,name))
  }
  const files={}
  each(dest,(file,rel)=>{files[rel]=hash(file)})
  save(join(snap,'backup.json'),files)
  journal={site,id:path.basename(snap),db:hash(join(data,'auto.cnf')),index:hash(join(snap,'backup.json'))}
  log('冷备份完成并已逐文件复核。')
}
function prepare(){
  snap=join(folder,suffix())
  mkdir(folder)
  fs.mkdirSync(snap)
  const stage=join(snap,'stage')
  fs.mkdirSync(stage)
  execute(join(jdk,'bin/jar.exe'),['-xf',join(payload,site+'.war')],{cwd:stage})
  verify(stage,expected.web)
  catalogueImages(stage,true)
  const oldWeb=join(app,'WEB-INF')
  for(const f of fs.readdirSync(oldWeb)){
    if(/\.(?:properties|cer|pem|p12|jks|crt)$/i.test(f))copy(join(oldWeb,f),join(stage,'WEB-INF',f))
  }
  for(const name of ['uploads','creator-media','media-uploads']){
    if(exists(join(app,name)))copyDir(join(app,name),join(stage,name))
  }
  assert(hash(join(stage,'WEB-INF/runtime.properties'))===hash(join(app,'WEB-INF/runtime.properties')),'运行配置复制失败')
}
function installFiles(){
  const manifest=read(checksum)
  for(const [name,h] of Object.entries(expected.root)){
    const file=safe(root,name)
    mkdir(path.dirname(file))
    const from=join(payload,name)
    assert(hash(from)===h,'升级文件已变动 '+name)
    atomic(file,fs.readFileSync(from))
    manifest[name]=h
  }
  save(checksum,manifest)
  log(role('verify'))
  move(app,join(snap,'old-web'))
  if(exists(work))move(work,join(snap,'old-cache'))
  move(join(snap,'stage'),app)
  verify(app,expected.web)
}
async function start(version){
  await startDatabase()
  let info=await startTomcat()
  assert(info.version===version,'启动版本不符，应为 '+version)
  if(idx&&version==='4.0'){
    for(let i=0;i<2&&info.platform!=='ok';i++){
      await sleep(1500)
      info=await health()
    }
    assert(info.platform==='ok','无法连通聚量，请检查 A 机、证书与网络')
  }
  log('V'+version+'  '+cfg.publicOrigin+'/'+site+'/  HTTPS、数据库正常。'+(idx?' 聚量连接 '+info.platform:''))
}
function validateBackup(){
  const index=join(snap,'backup.json')
  assert(hash(index)===journal.index,'备份索引校验失败')
  const files=read(index)
  assert(files['private/data/auto.cnf']===journal.db&&files['private/run/webapps/'+site+'/WEB-INF/runtime.properties']&&
    files[site+'.war']&&files['checksums.json'],'备份内容不完整')
  verify(join(snap,'before'),files)
}
async function restore(){
  assert(journal&&journal.phase!=='rolledBack','没有待回滚的升级记录')
  validateBackup()
  const before=join(snap,'before'),archive=join(snap,'rollback-'+suffix())
  const restored=join(archive,'stage')
  copyDir(join(before,'private/run/webapps',site),restored)
  await stopForWrite()
  setPhase('restoring')
  for(const name of [...Object.keys(expected.root),'checksums.json']){
    const origin=safe(before,name),dest=safe(root,name)
    if(exists(origin)){
      // Keep the root manifest readable even if recovery is interrupted between files.
      if(exists(dest))copy(dest,join(archive,'root',name))
      mkdir(path.dirname(dest))
      atomic(dest,fs.readFileSync(origin))
    }else if(exists(dest))move(dest,join(archive,'root',name))
  }
  if(exists(app))move(app,join(archive,'web'))
  if(exists(work))move(work,join(archive,'cache'))
  move(restored,app)
  log(role('verify'))
  setPhase('rolledBack')
  log('已恢复升级前的程序。保留数据库的新增表和全部现有记录，未回写冷备份。')
  await start('3.0')
}
async function upgrade(){
  prepare()
  let changing=false
  try{
    await stopForWrite()
    backup()
    setPhase('applying')
    changing=true
    await startDatabase()
    migrate()
    installFiles()
    await start('4.0')
    setPhase('active')
    log('升级成功。备份保存在 '+snap+'，含私密数据，勿公开。')
  }catch(e){
    log('升级未完成。'+e.message)
    if(changing){
      log('尝试恢复原应用。若被中断，可使用 02_rollback.cmd 再次恢复。')
      await restore()
    }else{
      log('尚未更改应用文件，尝试启动原站。')
      await start('3.0')
    }
    throw Error('升级未生效，已启动原站。请检查上述原因后再试。')
  }
}
async function main(){
  sourceCheck()
  await checkRunning()
  if(action==='check'){
    log('预检完成。未启停服务、执行数据库迁移或替换程序。')
    return
  }
  if(action==='rollback')return restore()
  if(journal?.phase==='active'){
    catalogueImages(app,true)
    await start('4.0')
    log('已运行此版本，无需重复迁移。')
    return
  }
  await upgrade()
}
main().catch(error=>{
  log('未完成。'+error.message)
  if(['applying','restoring'].includes(journal?.phase))log('请勿重新安装。排除文件占用、端口或证书问题后，运行 02_rollback.cmd 恢复本站。')
  process.exitCode=1
})

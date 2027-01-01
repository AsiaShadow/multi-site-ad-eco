import {mkdir,copyTree as cp,outputPath} from './project-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawnSync,spawn} from 'node:child_process'
import net from 'node:net'

const tc=process.env.ECO_TOMCAT||'C:/Tomcat 11.0'
const qa=process.argv.includes('qa')
const stage=process.argv.includes('stage')
if(stage&&['qa','stop','serve'].some(a=>process.argv.includes(a)))throw Error('暂存构建不允许启停服务')
const base=path.resolve(stage?'.runtime/v4-stage':qa?'.runtime/qa-tomcat':'.runtime/tomcat')
const origin=qa?'http://localhost:18281':'http://localhost:18280'
const stopPort=qa?18286:18285
const javaHome=process.env.ECO_JDK||spawnSync('javac',['-J-Dstderr.encoding=UTF-8','-J-XshowSettings:properties','-version'],{encoding:'utf8',windowsHide:true}).stderr?.match(/java\.home\s*=\s*([^\r\n]+)/)?.[1]?.trim()||process.env.JAVA_HOME
const jdk=exe=>javaHome?path.join(javaHome,'bin',exe+'.exe'):exe
const repo=path.join(os.homedir(),'.m2/repository')
const sites=['ads','mall','news','reels']
const siteRoles={mall:'ADVERTISER',news:'PUBLISHER',reels:'PUBLISHER',ads:'PLATFORM'}
const deps=['com.mysql:mysql-connector-j:9.1.0','com.fasterxml.jackson.core:jackson-databind:2.18.2','com.fasterxml.jackson.core:jackson-annotations:2.18.2','com.fasterxml.jackson.core:jackson-core:2.18.2','com.zaxxer:HikariCP:6.2.1','org.slf4j:slf4j-api:2.0.16','org.slf4j:slf4j-simple:2.0.16'].map(coord=>{
 const [group,artifact,version]=coord.split(':')
 return path.join(repo,group.replaceAll('.','/'),artifact,version,artifact+'-'+version+'.jar')
})
const exec=(exe,args,cwd='.')=>{
 const run=spawnSync(exe,args,{cwd,windowsHide:true,stdio:'inherit'})
 if(run.status!==0)throw Error(exe+' failed: '+(run.error||run.status))
}
function javaFiles(source){
 return fs.readdirSync(source,{recursive:true}).filter(x=>x.endsWith('.java')).map(x=>path.join(source,x))
}
const args=process.argv.slice(2)
const keys=JSON.parse(fs.readFileSync('.runtime/private.json'))
const shutdown='STOP'+keys.root.substring(qa?24:0,qa?48:24)
if(args.includes('stop')){
 const socket=net.createConnection(stopPort,'127.0.0.1',()=>socket.end(shutdown+'\r\n'))
 socket.on('error',e=>{if(e.code!=='ECONNRESET')console.log(e.message)})
}else if(args.includes('serve')){
 const log=fs.openSync(outputPath(path.join(base,'logs/console.log')),'a')
 const child=spawn(jdk('java'),['-Dfile.encoding=UTF-8','-Dcatalina.home='+tc,'-Dcatalina.base='+base,'-Djava.io.tmpdir='+base+'/temp','-Djava.util.logging.config.file='+base+'/conf/logging.properties','-Djava.util.logging.manager=org.apache.juli.ClassLoaderLogManager','-cp',tc+'/bin/bootstrap.jar;'+tc+'/bin/tomcat-juli.jar','org.apache.catalina.startup.Bootstrap','start'],{windowsHide:true,detached:true,stdio:['ignore',log,log]})
 child.unref()
 console.log('Tomcat PID',child.pid,origin+'/ads/')
}else{
 for(const p of ['conf','temp','logs','webapps','work'])mkdir(base+'/'+p)
 for(const file of ['web.xml','context.xml','catalina.properties','logging.properties','jaspic-providers.xml'])cp(tc+'/conf/'+file,base+'/conf/'+file)
 if(!stage)fs.writeFileSync(outputPath(base+'/conf/server.xml'),'<Server address="127.0.0.1" port="18285" shutdown="'+shutdown+'"><Service name="Catalina"><Connector port="18280" address="127.0.0.1" protocol="HTTP/1.1" URIEncoding="UTF-8" maxThreads="120" maxPostSize="3000000"/><Engine name="Catalina" defaultHost="localhost"><Host name="localhost" appBase="webapps" deployOnStartup="true" autoDeploy="false" unpackWARs="true"/></Engine></Service></Server>')
 if(qa){
   const server=outputPath(base+'/conf/server.xml')
   fs.writeFileSync(server,fs.readFileSync(server,'utf8').replace('18285','18286').replace('18280','18281'))
 }
 const runtimeKeys=qa?JSON.parse(fs.readFileSync('.runtime/qa-keys.json')):keys.sites
 const dbPrefix=qa?'eco_qa_':'eco_'
 const selected=sites.filter(s=>args.includes(s))
 const list=selected.length?selected:sites
 if(qa&&!args.includes("compile")){
   const credentials=JSON.parse(fs.readFileSync('.runtime/qa-keys.json'))
   for(const site of sites){
     const target=outputPath(path.join(base,'webapps',site))
     const src=outputPath(path.join('.runtime/tomcat/webapps',site))
     cp(src,target,true)
     const props={origin,networkRole:siteRoles[site],jdbc:'jdbc:mysql://127.0.0.1:18336/eco_qa_'+site+'?useSSL=false&allowPublicKeyRetrieval=true&characterEncoding=utf8&connectionTimeZone=Asia/Shanghai',user:'eco_qa_'+site,...credentials[site]}
     if(site==='ads')for(const s of sites)props['key.'+s]=credentials[s].key
     fs.writeFileSync(outputPath(target+'/WEB-INF/runtime.properties'),Object.entries(props).map(kv=>kv.join('=')).join('\n'))
   }
   process.exit(0)
 }
 if(!args.includes('ui')){
   const api=tc+'/lib/servlet-api.jar'
   for(const file of deps)if(!fs.existsSync(file))throw Error('Missing dependency: '+file)
   const javac=(files,dest,extra=[])=>{mkdir(dest);exec(jdk('javac'),['-J-Dstderr.encoding=UTF-8','-J-Dstdout.encoding=UTF-8','-encoding','UTF-8','--release','21','-proc:none','-classpath',[api,...deps,...extra].join(';'),'-d',dest,...files])}
   const shared='common/target/classes'
   javac(javaFiles('common/src/main/java'),shared)
   for(const site of list){
     const target=outputPath(path.join(base,'webapps',site))
     const inf=target+'/WEB-INF'
     mkdir(inf+'/lib')
     cp(shared,inf+'/classes')
     for(const lib of deps)cp(lib,inf+'/lib/'+path.basename(lib))
     const files=javaFiles(site+'/src/main/java')
     if(files.length)javac(files,inf+'/classes',[shared])
     const props={origin,networkRole:siteRoles[site],jdbc:'jdbc:mysql://127.0.0.1:18336/'+dbPrefix+site+'?useSSL=false&allowPublicKeyRetrieval=true&characterEncoding=utf8&connectionTimeZone=Asia/Shanghai',user:dbPrefix+site,...runtimeKeys[site]}
     if(site==='ads')for(const s of sites)props['key.'+s]=runtimeKeys[s].key
     if(!stage)fs.writeFileSync(outputPath(inf+'/runtime.properties'),Object.entries(props).map(kv=>kv.join('=')).join('\n'))
     cp('common/status.html',target+'/status.html')
     if(site==='ads'){
       cp('ads/src/main/webapp/mall-products.jsp',target+'/mall-products.jsp')
       cp('common/adpulse.js',target+'/adpulse.js')
       cp('common/sandbox.svg',target+'/sandbox.svg')
     }
     if(site==='news'||site==='reels')cp('common/sdk.js',target+'/sdk.js')
     console.log('Compiled '+site)
   }
 }
 if(!args.includes('java')){
   for(const site of list){
     const frontend=site+'/frontend'
     if(!fs.existsSync(frontend+'/node_modules/vite'))exec('cmd.exe',['/d','/c','npm.cmd install --no-fund --no-audit --cache ../../.runtime/npm'],frontend)
     if(!args.includes('pack'))exec('cmd.exe',['/d','/c','npm.cmd run build'],frontend)
     const target=outputPath(path.join(base,'webapps',site))
     cp(frontend+'/dist',target)
     // Deployable WARs exclude runtime secrets. Inject per-site settings at deployment.
     if(fs.existsSync(target+'/WEB-INF/classes')){
       mkdir(site+'/target')
       exec(jdk('jar'),['--create','--file',outputPath(site+'/target/'+site+'.war'),'-C',frontend+'/dist','.', '-C',target,'WEB-INF/classes','-C',target,'WEB-INF/lib','-C',target,'status.html',...(site==='ads'?['-C',target,'adpulse.js','-C',target,'sandbox.svg','-C',target,'mall-products.jsp']:[]),...(['news','reels'].includes(site)?['-C',target,'sdk.js']:[])])
     }
   }
 }
}

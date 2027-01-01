// Assemble only files needed for one role. Never package runtime.properties.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
const run=process.env.ECO_LAB_RUN||''
if(!/^[a-z0-9]{0,8}$/.test(run))throw Error('Unexpected lab run id')
const dest=path.resolve('.runtime/'+(run?'v4-source-'+run:'v4-source'))
for(const site of ['ads','mall','news','reels']){
  const root=path.join(dest,site)
  for(const name of [site,'tools','common'])fs.mkdirSync(path.join(root,name),{recursive:true})
  for(const name of [site,'common'])for(const file of fs.readdirSync(name).filter(f=>f.endsWith('.sql')))
    fs.copyFileSync(name+'/'+file,path.join(root,name,file))
  for(const file of ['fieldnotes.txt','dispatches.txt','p1-data.mjs','p1-network.mjs','v4-demo.mjs','schema.mjs'])fs.copyFileSync('tools/'+file,path.join(root,'tools',file))
  fs.copyFileSync('tools/role.mjs',path.join(root,'role.mjs'))
  const guides=['V4.md','授权回执与数据留存.md','真实性校验与风控.md','adpulse-api.json']
  for(const name of guides)fs.copyFileSync('docs/v4.0/'+(name==='V4.md'?'Connect.md':name),path.join(root,name))
  fs.copyFileSync('docs/v3.0/P0-部署与验收.md',path.join(root,'README.md'))
  const guide=fs.readFileSync('docs/v3.0/P1-联调手册.md','utf8').replace('](P0-部署与验收.md)','](README.md)')
  fs.writeFileSync(path.join(root,'P1.md'),guide)
  if(site==='ads'){
    fs.mkdirSync(path.join(root,'examples'),{recursive:true})
    for(const file of ['v3-commerce.mjs','v4-validate.mjs','identity.html','adpulse-connect.mjs','adpulse-shop.mjs','product.json','v4_shop.py'])fs.copyFileSync('examples/'+file,path.join(root,'examples',file))
    fs.copyFileSync('examples/provider_report.py',path.join(root,'examples/provider_report.py'))
    fs.copyFileSync('examples/v3_publisher.py',path.join(root,'v3_publisher.py'))
    fs.copyFileSync('docs/v3.0/nginx-ads.conf.example',path.join(root,'nginx-ads.conf.example'))
    fs.copyFileSync('examples/v3-publisher.mjs',path.join(root,'examples/v3-publisher.mjs'))
  }
  fs.copyFileSync(site+'/target/'+site+'.war',path.join(root,site+'.war'))
  fs.writeFileSync(path.join(root,'role.json'),JSON.stringify({site},null,2))
  if(site==='ads')fs.cpSync('mall/frontend/dist/images',path.join(root,'images'),{recursive:true})
  fs.writeFileSync(path.join(root,'config.example.json'),JSON.stringify({
    port:19080+['ads','mall','news','reels'].indexOf(site),
    publicOrigin:'https://'+site+'.test:8443',apiBase:'https://ads.test:8443/ads/api',browserOrigin:'https://ads.test:8443',
    ...(site==='ads'?{origins:{mall:'https://mall.test:8443',news:'https://news.test:8443',reels:'https://reels.test:8443'}}:{}),
    mysqlPort:3306,prefix:'eco_v3_'
  },null,2))
  fs.copyFileSync('docs/v3.0/P2-功能与验收.md',path.join(root,'P2.md'))
  fs.copyFileSync('docs/v3.0/第三方电商与跨站授权.md',path.join(root,'Commerce.md'))
  const hashes={}
  for(const folder of ['common','tools',site,'images','examples','.']){
    if(!fs.existsSync(path.join(root,folder)))continue
    const files=folder==='.'?[site+'.war','role.mjs','role.json','config.example.json','README.md','P1.md','P2.md','Commerce.md',...guides,...(site==='ads'?['v3_publisher.py','nginx-ads.conf.example']:[])]:fs.readdirSync(path.join(root,folder),{recursive:true})
    for(const f of files){
      const file=path.join(root,folder,f)
      if(fs.statSync(file).isFile())hashes[path.relative(root,file).split(path.sep).join('/')]=createHash('sha256').update(fs.readFileSync(file)).digest('hex')
    }
  }
  fs.writeFileSync(path.join(root,'checksums.json'),JSON.stringify(hashes,null,2))
  console.log('Ready',root)
}

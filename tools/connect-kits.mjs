// Build deterministic, allowlisted partner downloads. Run at the end of the ads UI build.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {deflateRawSync} from 'node:zlib'
import {createHash} from 'node:crypto'
const root=fileURLToPath(new URL('../',import.meta.url))
const target=path.join(root,'ads/frontend/dist/connect')
fs.mkdirSync(target,{recursive:true})
function zip(files){
 const blocks=[],directory=[]
 let offset=0
 for(const [name,data] of files){
  const packed=deflateRawSync(data,{level:9})
  const filename=Buffer.from(name)
  let c=-1
  for(const n of data){c^=n;for(let b=0;b<8;b++)c=(c>>>1)^((c&1)?0xedb88320:0)}
  const header=Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50,0);header.writeUInt16LE(20,4);header.writeUInt16LE(0x800,6)
  header.writeUInt16LE(8,8);header.writeUInt16LE(0x5c21,12)
  header.writeUInt32LE(~c>>>0,14);header.writeUInt32LE(packed.length,18);header.writeUInt32LE(data.length,22);header.writeUInt16LE(filename.length,26)
  const central=Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);header.copy(central,6,4,30);central.writeUInt32LE(offset,42)
  blocks.push(header,filename,packed);directory.push(central,filename)
  offset+=header.length+filename.length+packed.length
 }
 const index=Buffer.concat(directory),end=Buffer.alloc(22)
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10)
 end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16)
 return Buffer.concat([...blocks,index,end])
}
const read=f=>fs.readFileSync(path.join(root,f))
const shared=['docs/v4.0/adpulse-api.json','examples/v4-validate.mjs']
const hashes=[]
for(const [kind,sources] of Object.entries({
 publisher:['examples/adpulse-connect.mjs','common/adpulse.js','examples/v3-publisher.mjs','examples/v3_publisher.py'],
 commerce:['examples/adpulse-shop.mjs','examples/v3-commerce.mjs','examples/v4_shop.py','examples/product.json']
})){
 const files=[['README.md',read('docs/v4.0/connect/'+kind+'.md')],...[...shared,...sources].map(f=>[path.basename(f),read(f)])]
 const body=zip(files)
 fs.writeFileSync(path.join(target,kind+'.zip'),body)
 hashes.push(createHash('sha256').update(body).digest('hex')+'  '+kind+'.zip')
}
fs.writeFileSync(path.join(target,'SHA256SUMS.txt'),hashes.join('\n')+'\n')

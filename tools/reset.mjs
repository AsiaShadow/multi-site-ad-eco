import fs from 'node:fs'
import path from 'node:path'
import {openPort,run} from './infra.mjs'
export async function ensureReset(){
 if(process.env.ECO_RESET_CONFIRM!=='RESET')throw Error('未确认恢复，已取消。')
 if(await openPort(18336))throw Error('数据库未完全退出，已取消。')
 const base=fs.realpathSync('.runtime')
 if(path.dirname(base)!==fs.realpathSync('.'))throw Error('运行目录必须位于项目内。')
 const backup=path.join(base,'snapshots',String(Date.now()))
 fs.mkdirSync(backup,{recursive:true})
 if(!fs.realpathSync(backup).startsWith(base+path.sep))throw Error('备份目录无效')
 // Only archive this project's runtime data. Keep credentials unchanged for the rebuilt instance.
 for(const file of ['data','ads.installed','news.installed','mall.installed','reels.installed','qa-ads.installed','qa-news.installed','qa-mall.installed','qa-reels.installed','demo.seeded','bootstrap.sql','mysql.log']){
   const from=path.join(base,file)
   if(!fs.existsSync(from))continue
   if(fs.realpathSync(from)!==from)throw Error('拒绝移动链接目录')
   fs.renameSync(from,path.join(backup,file))
 }
 console.log('已保留旧实例备份 '+backup)
 await run('database')
 await run('demo')
 // Import the separate, paused network after the legacy demo reserves its request IDs.
 await run('database')
}
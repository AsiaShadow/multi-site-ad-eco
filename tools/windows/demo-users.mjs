import assert from 'node:assert/strict'
import {pbkdf2Sync,randomBytes} from 'node:crypto'

// Explicit list for the Windows classroom packages. Never infer demo accounts from a role alone.
export const demoPassword='Demo@2026'
export const roles={
  ads:{admin:'ADMIN',advertiser:'ADVERTISER',news:'PUBLISHER',reels:'PUBLISHER'},
  mall:{merchant:'MERCHANT',user:'USER',buyer:'USER'},
  news:{reader:'USER',user:'USER',buyer:'USER',editor:'EDITOR'},
  reels:{reviewer:'ADMIN',viewer:'USER',user:'USER',buyer:'USER'}
}
const labels={ads:'聚量智投',mall:'星选商城',news:'潮汐资讯',reels:'光年视界'}

export function checkAccounts(site,accounts){
  assert(Object.hasOwn(roles,site)&&Array.isArray(accounts)&&accounts.length===Object.keys(roles[site]).length,
    '本站初始账号数量不符，停止操作')
  assert(new Set(accounts.map(a=>a.id)).size===accounts.length&&new Set(accounts.map(a=>a.user)).size===accounts.length,
    '初始账号重复，停止操作')
  for(const {id,user,salt,password} of accounts){
    assert(typeof id==='string'&&/^[1-9]\d*$/.test(id)&&typeof user==='string'&&Object.hasOwn(roles[site],user)
      &&typeof salt==='string'&&/^[0-9a-f]{64}$/.test(salt)&&typeof password==='string'&&password.length>0,
    '初始账号与演示名单不符，停止操作')
  }
}
export function demoAccount({id,user}){
  return {id,user,password:demoPassword,salt:randomBytes(32).toString('hex')}
}
export function passwordHash({password,salt}){
  return pbkdf2Sync(password,salt,600000,32,'sha256').toString('hex')
}
export function loginText(site,accounts){
  const title=accounts.every(a=>a.password===demoPassword)?'受控演示账号，仅向参与者开放访问':'初始登录信息，请勿转发'
  return '\uFEFF'+labels[site]+'  '+title+'\r\n'+accounts.map(a=>a.user+'    '+a.password).join('\r\n')+'\r\n'
}

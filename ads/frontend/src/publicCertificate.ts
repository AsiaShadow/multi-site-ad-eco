// Strictly accept one PEM or DER X.509 certificate. Reject PFX, keys and extra content locally.
export async function readPublicCertificate(file:File) {
  if(file.size>16384||!/\.(cer|pem|crt)$/i.test(file.name))throw Error('只选择单张 .cer、.crt 或 .pem 站点公钥证书。')
  let data=new Uint8Array(await file.arrayBuffer())
  const bad='无法识别为单张公钥证书。请勿选择证书链、私钥或 PFX。'
  if(data[0]!==48){
    const pem=new TextDecoder().decode(data).trim().match(/^-----BEGIN CERTIFICATE-----\s+([A-Za-z0-9+/=\s]+)\s+-----END CERTIFICATE-----$/)
    if(!pem)throw Error(bad)
    try{data=Uint8Array.from(atob(pem[1].replace(/\s/g,'')),c=>c.charCodeAt(0))}
    catch{throw Error(bad)}
  }
  function value(start:number,tag:number){
    if(data[start]!==tag)throw Error(bad)
    let i=start+1,n=data[i++]
    if(n>=128){
      const len=n-128
      if(len<1||len>2)throw Error(bad)
      n=0
      for(let k=0;k<len;k++)n=n*256+data[i++]
    }
    if(!n||i+n>data.length)throw Error(bad)
    return [i,i+n]
  }
  const [start,end]=value(0,48)
  const [,certEnd]=value(start,48)
  const [,algEnd]=value(certEnd,48)
  const [,sigEnd]=value(algEnd,3)
  if(sigEnd!==end||end!==data.length||data.length>12288)throw Error(bad)
  if(!crypto.subtle)throw Error('请在受信任的 HTTPS 管理页面核对指纹。')
  const digest=await crypto.subtle.digest('SHA-256',data)
  const peerFingerprint=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')
  return {peerCertificate:btoa(String.fromCharCode(...data)),peerFingerprint}
}

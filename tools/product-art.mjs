// Original vector catalogue illustrations. Run once when authoring the bundled colour collection.
import {writeFileSync} from 'node:fs'
const colors=['#00786a','#df512a','#3358bc','#a67743','#222b3f','#5b527e','#b22c49','#006587','#cc870f','#5d743d']
const shade='fill="url(#paint)"'
const models=[
  '<path d="M253 120H347V165Q347 184 381 212V463Q381 495 347 495H253Q219 495 219 463V212Q253 184 253 165Z" '+shade+'/><rect x="240" y="114" width="120" height="47" rx="11" fill="#252c35"/><path d="M262 113Q239 35 302 46Q360 45 336 113" fill="none" stroke="#252c35" stroke-width="14"/><path d="M231 226H369M231 460H369" stroke="white" opacity=".5"/><text x="304" y="420" font-size="68" fill="white" transform="rotate(-90 305 405)">FLOW</text>',
  '<rect x="106" y="152" width="388" height="285" rx="58" '+shade+'/><rect x="119" y="175" width="362" height="249" rx="48" fill="url(#dots)"/><path d="M221 163H263M280 163H322M339 163H381" stroke="#eee" stroke-width="5"/><circle cx="305" cy="299" r="44" fill="#171b21"/><path stroke="white" stroke-width="6" d="M282 295v9m11-21v33m12-45v56m11-37v18m11-14v9"/>',
  '<rect x="176" y="126" width="220" height="330" rx="40" fill="#23242a"/><rect x="175" y="162" width="220" height="263" '+shade+'/><rect x="204" y="98" width="160" height="42" rx="7" fill="#25282b"/><path d="M365 147H470V450H365Z" fill="#272828"/><path d="M453 159V445" stroke="#ece2ca" stroke-dasharray="9 11" stroke-width="14"/><text x="191" y="309" font-size="82" fill="#fff">400</text><text x="196" y="356" font-size="18" fill="#fff">COLOR FILM / 36</text>',
  '<path d="M397 212C568 139 567 406 392 382" fill="none" stroke="#343232" stroke-width="27"/><path d="M145 177H424L404 426Q291 453 164 426Z" '+shade+'/><ellipse cx="285" cy="179" rx="141" ry="30" fill="#232325" stroke="#aaa" stroke-width="6"/><ellipse cx="285" cy="184" rx="123" ry="21" fill="#574033"/><path d="M217 340L264 295L291 320L331 267L365 340Z" fill="white"/>',
  '<path d="M221 105Q300 159 379 105L488 150L557 245L469 306L437 269V488Q300 507 163 488V269L131 306L43 245L112 150Z" '+shade+'/><path d="M221 105Q300 235 379 105M142 148L163 269M458 148L437 269" fill="none" stroke="#142130" stroke-opacity=".4" stroke-width="8"/><path d="M183 388L417 320M183 405L417 337" stroke="#fff" stroke-opacity=".7" stroke-width="6"/><text x="316" y="223" fill="white" font-size="18">MOTION</text>',
  '<rect x="98" y="104" width="403" height="369" rx="22" '+shade+'/><circle cx="276" cy="275" r="144" fill="#131d21"/>'+Array.from({length:26},(_,i)=>'<circle cx="276" cy="275" r="'+(49+i*3.5)+'" fill="none" stroke="#3d474d"/>').join('')+'<circle cx="276" cy="275" r="42" fill="#f1dfb0"/><circle cx="276" cy="275" r="7"/><path d="M454 167V327L393 385" fill="none" stroke="#ced0cd" stroke-width="10"/><circle cx="454" cy="164" r="22" fill="#15202a"/><circle cx="157" cy="430" r="19" fill="#dadada"/>',
  '<circle cx="292" cy="285" r="195" fill="#161923"/><circle cx="292" cy="285" r="184" '+shade+'/><circle cx="292" cy="285" r="165" fill="url(#glass)" stroke="#222c30" stroke-width="12"/><path d="M197 154L386 417L324 443L156 210Z" fill="white" opacity=".1"/><text x="228" y="463" fill="white" font-size="12">ND  /  VARIABLE</text>',
  '<path d="M232 224C120 -10 480 -10 368 224" fill="none" stroke="#342e2a" stroke-width="10"/><rect x="208" y="212" width="184" height="230" rx="30" fill="#fff1c4"/><path d="M144 211L259 137H341L456 211V230H144Z M181 411H419L437 464H163Z" '+shade+'/><path d="M236 230V411M364 230V411" fill="none" stroke="#342e2a" stroke-width="8"/><circle cx="300" cy="439" r="14" fill="white"/>'
]
for(let i=0;i<80;i++){
 const model=i%8, tone=Math.floor(i/8),color=colors[(tone+model)%10]
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
 <defs>
 <linearGradient id="paint"><stop stop-color="#15202d"/><stop offset=".09" stop-color="${color}"/><stop offset=".5" stop-color="${color}"/><stop offset="1" stop-color="#14212a"/></linearGradient>
 <linearGradient id="glass" x2=".8" y2="1"><stop stop-color="#17354d"/><stop offset=".54" stop-color="#196779"/><stop offset="1" stop-color="#1d0d36"/></linearGradient>
 <linearGradient id="scene" x2=".4" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="${color}" stop-opacity=".22"/></linearGradient>
 <pattern id="dots" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="2.7" fill="#131b21" opacity=".65"/></pattern>
 <radialGradient id="shadow"><stop stop-opacity=".24"/><stop offset="1" stop-opacity="0"/></radialGradient></defs>
 <rect width="600" height="600" fill="#f9f8f6"/><rect width="600" height="600" fill="url(#scene)"/>
 <ellipse cx="308" cy="512" rx="208" ry="22" fill="url(#shadow)"/>
 <g transform="rotate(${[-10,7,0,-7,13][tone%5]} 300 290)" font-family="Arial,sans-serif" font-weight="900">${models[model]}</g></svg>`
 writeFileSync('mall/frontend/public/images/collection-'+i+'.svg',svg)
}

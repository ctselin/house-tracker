import catalog from './walk-index.js?v=23'
import {forecast} from './forecasts.js'

export function walkText(meters){
 if(!Number.isFinite(meters)||meters<0)return '步行路線待確認'
 const fast=Math.max(1,Math.round(meters/80)),slow=Math.max(1,Math.round(meters/60))
 const time=meters<60?'不到 1 分鐘':`約 ${fast}${fast===slow?'':'–'+slow} 分鐘`
 return time+' · '+Math.round(meters).toLocaleString('zh-TW')+' 公尺'
}

// The browser loads only the local street tile. Coordinates never go to a routing API.
const cache=new Map()
async function getTile(tag){
 if(!cache.has(tag)){
  if(cache.size>=12)cache.delete(cache.keys().next().value)
  const url=new URL(`data/walk/${tag}.bin?v=23`,import.meta.url)
  const load=fetch(url).then(async response=>{
   if(!response.ok)throw new Error('無法載入步行路網')
   const buf=await response.arrayBuffer()
   const n=new DataView(buf).getUint32(0,true)
   if(n>65535||buf.byteLength<4+20*n||(buf.byteLength-4)%4)throw new Error('路網資料不完整')
   return {nodes:new Int16Array(buf,4,n*10),edges:new Uint16Array(buf,4+20*n)}
  }).catch(err=>{if(cache.get(tag)===load)cache.delete(tag);throw err})
  cache.set(tag,load)
 }
 return cache.get(tag)
}
function describe(seed,distanceMeters,muted){
 const [id,exit]=catalog.seeds[seed]
 const s=catalog.stations[id]
 const projects=s.shared||[s]
 const active=projects.find(p=>!muted.includes(p.project))
 if(!active)return null
 const row={...s,...active,exit,distanceMeters,approx:s.approx||exit.includes('概略')}
 if(row.project){
  row.forecast=s.shared?projects.map(p=>(p.project==='SBXD'?'汐東線':'基隆捷運')+forecast(p.project,p.code).short).join('、'):forecast(row.project,row.code)?.text||''
 }
 return row
}

export async function walkRoutes({lat,lng},{muted=[]}={}){
 const empty={operating:[],building:[]}
 if(!Number.isFinite(lat)||!Number.isFinite(lng))return empty
 const {size,tiles,limit}=catalog
 const mx=(lng-121)*100850,my=(lat-25)*110780
 const col=Math.floor(mx/size),row=Math.floor(my/size),tag=col*100+row+40
 if(!tiles.includes(tag))return empty
 const x=(mx-(col+.5)*size)*10,y=(my-(row+.5)*size)*10
 const {nodes,edges}=await getTile(tag)
 // Snap to the closest walkable segment, then follow the street graph
 // in either direction. Do not substitute a radius or a distance multiplier.
 let best=Infinity,a,b,da,db
 for(let i=0;i<edges.length;i+=2){
  const u=edges[i]*10,v=edges[i+1]*10
  const dx=nodes[v]-nodes[u],dy=nodes[v+1]-nodes[u+1],l2=dx*dx+dy*dy
  if(!l2)continue
  const px=x-nodes[u],py=y-nodes[u+1]
  const t=Math.max(0,Math.min(1,(px*dx+py*dy)/l2))
  const gap=(px-dx*t)**2+(py-dy*t)**2
  if(gap>=best)continue
  best=gap;a=u;b=v
  const len=Math.sqrt(l2)/10
  da=t*len;db=(1-t)*len
 }
 if(best>700**2)return empty
 const snap=Math.sqrt(best)/10,found=new Map()
 for(const [index,offset] of [[a,da],[b,db]]){
  for(let i=index+2;i<index+10;i+=2){
   const seed=nodes[i]
   if(!seed)continue
   const meters=nodes[i+1]+offset+snap
   const key=catalog.seeds[seed][0]
   if(meters>limit||meters>=(found.get(key)?.distanceMeters??Infinity))continue
   const match=describe(seed,meters,muted)
   if(match)found.set(key,match)
  }
 }
 const sorted=[...found.values()].sort((a,b)=>a.distanceMeters-b.distanceMeters)
 return {operating:sorted.filter(s=>!s.project).slice(0,2),building:sorted.filter(s=>s.project).slice(0,2)}
}

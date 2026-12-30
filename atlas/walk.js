// Apply the viewing tracker's existing estimate to straight-line metres.
export function walkingEstimate(distance,includeMeters=false){
 if(!Number.isFinite(distance)||distance<0)return ''
 const meters=distance*1.3
 const time=meters<80?'步行不到 1 分鐘':`步行約 ${Math.round(meters/80)} 分鐘`
 return includeMeters?`${time} · 約 ${Math.round(meters).toLocaleString('zh-TW')} 公尺`:time
}
export function distanceMeters(a,b){
 const rad=Math.PI/180
 const y=(b.lat-a.lat)*rad,x=(b.lng-a.lng)*rad
 const h=Math.sin(y/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(x/2)**2
 return 12742000*Math.asin(Math.sqrt(Math.min(1,h)))
}
export function nearestConstruction(point,stations){
 let best=null,min=Infinity
 for(const stop of stations){
  const d=distanceMeters(point,stop)
  if(d<min){best=stop;min=d}
 }
 return best?`興建中 · ${best.code} ${best.name} · ${walkingEstimate(min)}`:''
}

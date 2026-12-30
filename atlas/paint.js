// Offline basemap and overlays share Leaflet's Web Mercator projection.
import {prepare,createPlot} from './transport.js'
const fact=2**18, scale0=256*fact/360
const world=(lng,lat)=>[(lng-121)*scale0,scale0*(25-Math.asinh(Math.tan(lat*Math.PI/180))*180/Math.PI)]
const font='"Microsoft JhengHei","PingFang TC",system-ui,sans-serif'
const streetNames=['wood','field','built','park','bank','sea','River','water','lane','road','major','rail','freeway']
const detailNames=['wood','field','built','park','lane']
const offset=world(121,25)
const style={
 wood:['#c5dfc8'],field:['#dcead0'],park:['#b0dcb9'],built:['#dedfe5'],bank:['#efe6d0'],water:['#91c9e9'],sea:['#91c9e9'],
 River:[null,'#91c9e9',1.7],lane:[null,'#fff',1.35],road:[null,'#fff',2.7],major:[null,'#fff',4.7],rail:[null,'#c1c5ce',1.1],freeway:[null,'#fff5cf',3.8]
}
const loadJSON=async name=>{const r=await fetch('./data/'+name+'.json');if(!r.ok)throw Error(name);return r.json()}
const pack=(path,bounds)=>({path,bounds})
function binPaths(buf){
 const view=new DataView(buf),groups=new Map()
 let i=0
 function delta(){
   let a=0,b=0,c
   do{c=view.getUint8(i++);a|=(c&127)<<b;b+=7}while(c&128)
   return (a>>>1)^-(a&1)
 }
 while(i<buf.byteLength){
  let end=view.getUint32(i,true)+i+4;i+=4
  let x=0,y=0,start=true,cell
  while(i<end){
    x+=delta();y+=delta()
    let [a,b]=world(121+x/1e5,25+y/1e5)
    if(start){
      const k=Math.floor(a/5400)+','+Math.floor(b/5400)
      if(!groups.has(k))groups.set(k,pack(new Path2D(),[a,b,a,b]))
      cell=groups.get(k)
      cell.path.moveTo(a,b)
      start=false
    }else cell.path.lineTo(a,b)
    let d=cell.bounds
    d[0]=Math.min(d[0],a);d[1]=Math.min(d[1],b);d[2]=Math.max(d[2],a);d[3]=Math.max(d[3],b)
  }
 }
 return [...groups.values()]
}
function pathFrom(paths){
 let p=new Path2D()
 for(const path of paths)path.forEach(([lng,lat],i)=>p[i?'lineTo':'moveTo'](...world(lng,lat)))
 return p
}
function geoPaths(g){return pathFrom(g.type==='Polygon'?g.coordinates:g.coordinates.flat())}
export function contains(g,lng,lat){
 function ring(r){
   let hit=false
   for(let i=0,j=r.length-1;i<r.length;j=i++){
     let [x,y]=r[i],[a,b]=r[j]
     if(y>lat!==b>lat && lng<(a-x)*(lat-y)/(b-y)+x)hit=!hit
   }return hit
 }
 function poly(p){return ring(p[0])&&!p.slice(1).some(ring)}
 return g && (g.type==='Polygon'?poly(g.coordinates):g.coordinates.some(poly))
}
async function loadPath(base,k){
 const response=await fetch('data/'+k+'.bin')
 if(!response.ok)throw Error(k)
 base[k]=binPaths(await response.arrayBuffer())
}
// Search and pin placement need all places, but can run before fine street detail.
export async function loadDetails(D){
 const tasks=detailNames.map(k=>()=>loadPath(D.base,k))
 tasks.push(async()=>{
  const labels=await loadJSON('streets')
  D.labels=labels.map(([n,x,y,a,k,d])=>[n,...world(x,y),a,k,d])
 })
 // Retry only the unavailable file, keeping any layers already decoded.
 const results=await Promise.allSettled(tasks.map(async task=>{
  try{await task()}
  catch{
   await new Promise(resolve=>setTimeout(resolve,1500))
   await task()
  }
 }))
 return results.every(r=>r.status==='fulfilled')
}
export async function load(){
 const base=Object.fromEntries(streetNames.map(k=>[k,[]]))
 const [mrt,admin,land,amenities,files,roadData]=await Promise.all([
  ...['mrt','districts','zones','amenities'].map(loadJSON),
  Promise.all(['future-tpe','future-west','future-east','future-airport'].map(loadJSON)),loadJSON('roads'),
  ...streetNames.filter(k=>!detailNames.includes(k)).map(k=>loadPath(base,k))
 ])
 const districts=admin.features.map(({properties,geometry})=>({...properties,geometry,type:'districts',p:geoPaths(geometry)}))
 const zones=land.zones.map(v=>({...v,type:'zones',p:v.geometry&&geoPaths(v.geometry)}))
 const lines=mrt.lines.map(l=>({...l,p:pathFrom(l.paths)}))
 const stops=new Map()
 for(const l of lines)for(const s of l.stations){
   const k=s.name
   const station=stops.get(k)||{name:k,type:'mrt',lat:s.lat,lng:s.lng,services:[]}
   station.services.push({...s,id:l.id,color:l.color,line:l.name})
   stops.set(k,station)
 }
 const stations=[...stops.values()].sort((a,b)=>b.services.length-a.services.length)
 for(const s of stations){
    s.lng=s.services.reduce((a,v)=>a+v.lng,0)/s.services.length
    s.lat=s.services.reduce((a,v)=>a+v.lat,0)/s.services.length
 }
 for(const k of ['parks','markets'])for(const v of amenities[k])v.type=k
 const transport=prepare({files,roadData,world,pathFrom})
 const places=[...districts,...zones,...stations,...transport.future,...transport.roads,...transport.ramps,...transport.futureStops,...amenities.parks,...amenities.markets]
 for(const p of places)p.xy=world(p.lng,p.lat)
 return {...transport,lines,districts,zones,stations,parks:amenities.parks,markets:amenities.markets,places,base,labels:[],sources:[mrt,land,amenities]}
}
function round(ctx,x,y,w,h,r,fill,stroke){
 ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=fill;ctx.fill()
 if(stroke){ctx.lineWidth=1;ctx.strokeStyle=stroke;ctx.stroke()}
}
function dot(ctx,x,y,r,c,stroke,w=1.8){
 ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle=c;ctx.fill()
 if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=w;ctx.stroke()}
}
const cityLoc={'士林區':[121.532,25.097],'新店區':[121.543,24.974],'三峽區':[121.397,24.924],'北投區':[121.512,25.126],'林口區':[121.383,25.086],'淡水區':[121.451,25.181],'文山區':[121.573,24.992],'板橋區':[121.453,25.007],'內湖區':[121.588,25.076]}
const priority='台北車站 板橋 東門 大安 市政府 南港 西門 中山 松山 中正紀念堂 新店 北投 汐止 淡水 士林 三重 蘆洲 迴龍 亞東醫院 新莊 忠孝復興 古亭 劍南路 林口 南勢角'.split(' ')
export function renderer(map,canvas,D,S){
 const c=canvas.getContext('2d')
 const transit=createPlot(D,S,c,world)
 const cache=document.createElement('canvas')
 // This dense street layer is only read back into the display canvas.
 const b=cache.getContext('2d',{alpha:false,willReadFrequently:true})
 let frame=0,settle=0,paused=false,hits=[],prev='',origin
 let z,w,h,s,tx,ty,ratio,blocked,padX=0,padY=0
 canvas.style.transformOrigin='0 0'
 function resize(surface,width,height){
  // Assigning even the same size resets a canvas and its backing store.
  if(surface.width!==width)surface.width=width
  if(surface.height!==height)surface.height=height
 }
 const screen=([x,y])=>[x*s+tx,y*s+ty]
 const visible=(x,y,pad=15)=>x>=-pad&&y>=-pad&&x<=w+pad&&y<=h+pad
 const reset=ctx=>{ctx.setTransform(ratio,0,0,ratio,0,0);ctx.lineCap='round';ctx.lineJoin='round'}
 const proj=ctx=>{ctx.setTransform(s*ratio,0,0,s*ratio,tx*ratio,ty*ratio);ctx.lineCap='round';ctx.lineJoin='round'}
 const overlaps=(x,y,a,f)=>blocked.some(([l,t,r,b])=>x+a>l&&x-a<r&&y+f>t&&y-f<b)
 const block=(x,y,a,f)=>blocked.push([x-a,y-f,x+a,y+f])
 function label(n,x,y,size,color,weight=600,halo=3){
   c.font=weight+' '+size+'px '+font;c.textAlign='center';c.textBaseline='middle'
   c.strokeStyle='rgba(255,255,255,.94)';c.lineWidth=halo
   if(halo)c.strokeText(n,x,y)
   c.fillStyle=color;c.fillText(n,x,y)
 }
 function drawBase(){
  const id=[tx,ty,w,h,ratio,s].join('/')
  if(id===prev)return
  prev=id
  resize(cache,canvas.width,canvas.height)
  reset(b);b.fillStyle='#e9e9e7';b.fillRect(0,0,w,h)
  proj(b)
  const size=Math.min(2.5,Math.max(.44,2**((z-12.65)*.39)))
  for(const kind of streetNames){
   if(kind==='lane' && z<11.3)continue
   const [fill,stroke,lw]=style[kind]
   const paths=D.base[kind].filter(({bounds:[a,d,g,f]})=>g*s+tx>=-8&&f*s+ty>=-8&&a*s+tx<w+8&&d*s+ty<h+8)
   if(fill){
    b.fillStyle=fill
    for(const part of paths)b.fill(part.path,'evenodd')
   }else{
    if(kind==='major'||kind==='freeway'||kind==='road'&&z>=14){
     b.strokeStyle=kind==='freeway'?'#d6caa6':'#ced2d2'
     b.lineWidth=(lw*size+1.3)/s
     for(const part of paths)b.stroke(part.path)
    }
    b.strokeStyle=stroke;b.lineWidth=lw*size/s
    for(const part of paths)b.stroke(part.path)
   }
  }
 }
 function paint(){
  frame=0;const m=map.getSize()
  // An embedded map is zero-sized while its parent shows the house list.
  if(!m.x||!m.y)return
  // Draw a small margin for panning, included in the same pixel budget.
  padX=Math.min(260,Math.ceil(m.x*.14))
  padY=Math.min(160,Math.ceil(m.y*.14))
  w=m.x+2*padX;h=m.y+2*padY;z=map.getZoom();s=2**(z-18)
  canvas.style.left=-padX+'px';canvas.style.top=-padY+'px'
  canvas.style.width=w+'px';canvas.style.height=h+'px'
  // Bound both buffers on high-DPI and ultrawide displays. Map coordinates
  // and hit targets stay in CSS pixels regardless of raster resolution.
  ratio=Math.min(2,devicePixelRatio||1,4096/Math.max(w,h),Math.sqrt(4000000/(w*h)))
  resize(canvas,Math.max(1,Math.floor(w*ratio)),Math.max(1,Math.floor(h*ratio)))
  canvas.style.transform=''
  origin=map.latLngToContainerPoint([25,121])
  tx=origin.x+padX-offset[0]*s;ty=origin.y+padY-offset[1]*s
  reset(c);c.clearRect(0,0,w,h);blocked=[];hits=[]
  const opacity=k=>S.layers[k].on?S.layers[k].o/100:0
  if(opacity('base')){
   drawBase();c.globalAlpha=opacity('base');c.drawImage(cache,0,0,w,h);c.globalAlpha=1
  }
  proj(c)
  if(opacity('districts')){
   c.globalAlpha=opacity('districts');c.strokeStyle='#55667f';c.lineWidth=1.3/s;c.setLineDash([5/s,5/s])
   for(const a of D.districts)c.stroke(a.p)
   c.setLineDash([])
  }
  let zones=S.featured?D.zones.filter(v=>v.featured):D.zones
  if(opacity('zones')){
   for(const v of zones)if(v.p){
     c.globalAlpha=opacity('zones')*.36;c.fillStyle='#ab7aed';c.fill(v.p,'evenodd')
     c.globalAlpha=opacity('zones');c.strokeStyle='#8a4fc9';c.lineWidth=(z>=13?2:1.55)/s;c.stroke(v.p)
   }
  }
  if(S.choice?.geometry){
   c.globalAlpha=.09;c.fillStyle='#3658e9';c.fill(S.choice.p,'evenodd')
   c.globalAlpha=1;c.strokeStyle='#344eda';c.lineWidth=2.5/s;c.stroke(S.choice.p)
  }
  reset(c);c.globalAlpha=1
  if(S.choice&&S.radius){
    let v=S.choice,[x,y]=screen(world(v.lng,v.lat))
    dot(c,x,y,S.radius/(156543.03392*Math.cos(v.lat*Math.PI/180)/2**z),'#315fe515','#315fe5',1.7)
  }
  const V={opacity,proj,reset,s,z,visible,screen,block,hits,overlaps,round,label}
  transit.lines(V)
  const stationDots=[],services=S.ids,metroW=Math.min(8,Math.max(2.5,5+(z-12.6)*1.04))
  if(opacity('mrt')){
   const active=D.lines.filter(l=>services.includes(l.id))
   proj(c);c.globalAlpha=opacity('mrt')
   for(const outline of [true,false])for(const a of active){
    c.lineWidth=(metroW+(outline?2.8:0))/s;c.strokeStyle=outline?'white':a.color;c.stroke(a.p)
   }
   reset(c)
   for(const st of D.stations){
    const legs=st.services.filter(a=>services.includes(a.id))
    if(!legs.length)continue
    for(const l of legs){
      const [x,y]=screen(world(l.lng,l.lat))
      if(!visible(x,y))continue
      const radius=metroW*(legs.length>1?.93:.74)
      if(z>=11.35||legs.length>1)dot(c,x,y,radius,'white',legs.length>1?'#374358':l.color,Math.max(1.5,metroW*.4))
      hits.push({x,y,r:10,v:st});block(x,y,6,6)
    }
    const [x,y]=screen(st.xy)
    if(visible(x,y)&&z>=11.25)stationDots.push({st,x,y,major:legs.length>1||priority.includes(st.name)})
   }
  }
  transit.rail(V)
  if(opacity('districts')){
   c.globalAlpha=Math.min(1,opacity('districts')*1.27)
   for(const v of D.districts){
     let [x,y]=screen(cityLoc[v.name]?world(...cityLoc[v.name]):v.xy)
     const size=Math.min(23,Math.max(13,17+(z-12.25)*1.5))
     if(!visible(x,y,40))continue
     let a=size*1.7
     for(const [ox,oy] of [[0,0],[0,-18],[0,17],[-20,0],[20,0],[-14,-21],[14,21]]){
       let u=x+ox,t=y+oy
       if(overlaps(u,t,a,11))continue
       label(v.name,u,t,size,'#3c4b60',700,4.5);block(u,t,a,14)
       hits.push({x:u,y:t,r:10,ww:a,v});break
     }
   }
  }
  transit.labels(V)
  if(opacity('zones')){
    c.globalAlpha=Math.min(1,opacity('zones')*1.12)
    for(const v of zones){
      let [x,y]=screen(v.xy)
      if(!visible(x,y,60))continue
      if(!v.p){
       c.save();c.translate(x,y);c.rotate(.7854);round(c,-6,-6,12,12,2,'#9151d1','#fff');c.restore()
       hits.push({x,y,r:10,v});block(x,y,7,7)
      }
      if(z<(v.featured?12.1:14))continue
      const name=v.name.replace(/(市地重劃區|區段徵收區|重劃區)$/,'')||v.name
      let a=name.length*6.4+7
      const shifts=v.p?[0,-15,15,-28,28]:[-20,20]
      for(let dy of shifts){
       if(overlaps(x,y+dy,a,13))continue
       round(c,x-a,y+dy-11,2*a,22,6,'#faf6ff','#bc9be4')
       label(name,x,y+dy+.4,12.5,'#7136ab',650,0);block(x,y+dy,a+2,14)
       hits.push({x,y:y+dy,r:11,ww:a,v});break
      }
    }
  }
  if(opacity('mrt')){
   c.globalAlpha=opacity('mrt')
   for(const {st,x,y,major} of stationDots.sort((a,b)=>b.major-a.major)){
    if(z<13.5&&!major)continue
    const sz=z>14?14:12.5,a=st.name.length*sz/2+2
    for(const [dx,dy] of [[a+8,-2],[-a-8,-2],[0,-17],[0,17],[a+4,15],[-a-4,-15]]){
      if(overlaps(x+dx,y+dy,a+2,9))continue
      label(st.name,x+dx,y+dy,sz,'#283240',600,3.5);block(x+dx,y+dy,a+4,10)
      hits.push({x:x+dx,y:y+dy,r:9,ww:a,v:st});break
    }
   }
  }
  for(const k of ['parks','markets'])if(opacity(k)){
    c.globalAlpha=opacity(k)
    const color=k==='parks'?'#139565':'#eb8335'
    for(const v of D[k]){
     const [x,y]=screen(v.xy)
     if(!visible(x,y))continue
     const r=Math.max(2,Math.min(10,(z-10)*1.55))
     dot(c,x,y,r,color,'#fff',r>6?1.65:1)
     if(r>=7)label(k==='parks'?'園':'市',x,y+.5,11,'white',600,0)
     hits.push({x,y,r:Math.max(7,r+2),v});block(x,y,r,r)
     if(z>14.7){
       const a=v.name.length*6.4
       if(!overlaps(x,y-r-11,a,9)){label(v.name,x,y-r-11,13,color);block(x,y-r-11,a+4,9)}
     }
    }
  }
  if(opacity('base')){
   c.globalAlpha=opacity('base')
   for(const [name,X,Y,angle,k,len] of D.labels){
    if(z<({River:11,freeway:11.8,major:12,road:13.15,lane:15}[k]))continue
    const [x,y]=screen([X,Y])
    if(!visible(x,y)||len*scale0*s/1e5<name.length*14+10)continue
    const a=angle*Math.PI/180,half=name.length*6
    let ww=Math.abs(Math.cos(a))*half+6,hh=Math.abs(Math.sin(a))*half+6
    if(overlaps(x,y,ww+6,hh+7))continue
    c.save();c.translate(x,y);c.rotate(a)
    label(name,0,0,k==='River'?13:12,k==='River'?'#247ea7':'#74808b',500,k==='River'?2:3);c.restore()
    block(x,y,ww+10,hh+12)
   }
  }
  c.globalAlpha=1
  if(S.measure.length){
    c.beginPath();c.strokeStyle='#1d3356';c.lineWidth=3;c.setLineDash([6,4])
    const pts=S.measure.map(v=>screen(world(v.lng,v.lat)))
    pts.forEach(([x,y],i)=>c[i?'lineTo':'moveTo'](x,y));c.stroke();c.setLineDash([])
    pts.forEach(([x,y])=>dot(c,x,y,6,'white','#1d3356',3))
  }
  if(S.choice?.project&&opacity(S.choice.stage)){
   const [x,y]=screen(S.choice.xy)
   dot(c,x,y,10,'#2855f522','#245ee1',2.5)
  }else if(S.choice&&!S.choice.paths&&!S.choice.project){
   let [x,y]=screen(world(S.choice.lng,S.choice.lat))
   dot(c,x,y,10,'#2855f537')
   c.beginPath();c.moveTo(x,y);c.bezierCurveTo(x-3,y-5,x-14,y-13,x-14,y-23);c.arc(x,y-23,14,Math.PI,Math.PI*2);c.bezierCurveTo(x+14,y-13,x+3,y-5,x,y)
   c.fillStyle='#255bec';c.fill();c.lineWidth=2;c.strokeStyle='white';c.stroke();dot(c,x,y-23,5.5,'white')
  }
 }
 function hit({x,y},p){
   // Hit testing must use the current map coordinates, including just after zoom.
   if(settle||frame){
    clearTimeout(settle);settle=0
    cancelAnimationFrame(frame)
    paint()
   }
   x+=padX;y+=padY
   let best=Infinity,found
   for(const h of hits){
    const dx=Math.abs(h.x-x),dy=Math.abs(h.y-y),dist=Math.hypot(dx,dy)
    if((h.ww?dx<=h.ww&&dy<=h.r:dist<h.r+2)&&dist<best){best=dist;found=h.v}
   }
   if(!found)found=transit.hit({x,y})
   if(!found&&S.layers.zones.on&&S.layers.zones.o)found=D.zones.find(v=>(!S.featured||v.featured)&&contains(v.geometry,p.lng,p.lat))
   return found
 }
 function draw(){
  clearTimeout(settle);settle=0
  if(!paused&&!frame)frame=requestAnimationFrame(paint)
 }
 // Keep the previous raster aligned with Leaflet's moving marker pane.
 // Repaint only after the gesture settles or the view leaves that raster.
 function move(){
  if(paused||frame)return
  if(!origin)return draw()
  const k=map.getZoomScale(map.getZoom(),z)
  const next=map.latLngToContainerPoint([25,121])
  const x=next.x+padX-k*(origin.x+padX),y=next.y+padY-k*(origin.y+padY)
  if(k>2.5||x>padX||y>padY||x+k*w<w-padX||y+k*h<h-padY)return draw()
  canvas.style.transform=`matrix(${k},0,0,${k},${x},${y})`
  clearTimeout(settle)
  settle=setTimeout(draw,120)
 }
 function suspend(){
  paused=true
  clearTimeout(settle);settle=0
  cancelAnimationFrame(frame);frame=0
  origin=null;prev='';hits=[]
  canvas.style.transform=''
  resize(canvas,0,0);resize(cache,0,0)
 }
 function redrawBase(){prev='';draw()}
 for(const surface of [canvas,cache])surface.addEventListener('contextrestored',redrawBase)
 return {draw,move,hit,redrawBase,suspend,resume(){paused=false;draw()}}
}

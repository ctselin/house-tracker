import {forecast} from './forecasts.js'
// Line patterns distinguish project progress from solid operating lines.
export const stages={
 building:{label:'興建中',color:'#007e89',soft:'#def5f4',dash:[14,8],hint:'已開工，含分標施工、機電工程及通車前測試。'},
 approved:{label:'已核准待建',color:'#3b52db',soft:'#e9edff',dash:[10,7,2,7],hint:'原計畫已核定，主體尚未開工。淡海二期招標段仍需等修正案核定才能決標動工。'},
 planning:{label:'規劃中・未核准',color:'#bb2868',soft:'#fce8f1',dash:[5,7],hint:'可行性研究、綜合規劃或變更方案尚未完成興建核定程序。也包含暫緩的增站案。'},
 study:{label:'構想中・未核准',color:'#65547c',soft:'#f0ecf8',dash:[1,7],hint:'遠期構想或路網評估，走向和站位仍可能變更。'}
}
export const stageKeys=Object.keys(stages)
export const unapproved=['planning','study']
export const layerOf=v=>v.type==='future'?v.stage:v.type
export const sample=k=>`<svg viewBox="0 0 30 10" aria-hidden="true" width="30" height="10"><path d="M2 5H28" fill="none" stroke="${stages[k].color}" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${stages[k].dash.join(' ')}"/></svg>`
export const colors={freeway:'#186244',express:'#bc5119','入口':'#067552','出口':'#b5470c'}
export const roadKey=k=>['express','freeway'].includes(k)
export const shorten=v=>v.shortName||v.name.replace('社子－士林－北投－大同','社子線').replace('臺北東西向捷運構想（松機遷移）','松機東西向構想').replace('光復南北路廊（中和光復線臺北段）','光復南北路廊').replace('機場捷運・','機捷').replace('臺北市段','北市段')
export function prepare({files,roadData,world,pathFrom}){
 const lines=files.flatMap(f=>f.lines).sort((a,b)=>stageKeys.indexOf(a.stage)-stageKeys.indexOf(b.stage))
 const byStage=Object.fromEntries(stageKeys.map(k=>[k,lines.filter(v=>v.stage===k)]))
 const roads=roadData.roads
 const ramps=roadData.ramps
 const roadById=Object.fromEntries(roads.map(v=>[v.id,v]))
 const futureStops=[]
 const projectById=Object.fromEntries(lines.map(v=>[v.id,v]))
 for(const v of lines){
   v.type='future';v.short=shorten(v).replace(/（.*）/g,'').replace('新北市段','新北段')
   v.forecast=forecast(v.id)
   v.stations.forEach((st,i)=>{
     const o={...st,type:'future',stage:v.stage,project:v.id,forecast:forecast(v.id,st.code),idx:i,xy:world(st.lng,st.lat)}
     futureStops.push(o)
   })
 }
 for(const v of [...lines,...roads]){
   v.p=pathFrom(v.paths)
   const coords=v.paths.flat()
   const [x,y]=coords[Math.floor(coords.length/2)]||[v.stations[0]?.lng,v.stations[0]?.lat]
   v.lng=x;v.lat=y
   v.plot=v.paths.map(p=>p.map(([lng,lat])=>world(lng,lat)))
 }
 for(const [i,v] of ramps.entries()){
   v.type='ramps';v.idx=i;v.xy=world(v.lng,v.lat);v.p=pathFrom([v.path])
 }
 const freeways=roads.filter(a=>a.type==='freeway')
 const express=roads.filter(a=>a.type==='express')
 return {...byStage,future:lines,futureStops,roads,roadById,projectById,ramps,freeway:freeways,express,roadSources:roadData.sources}
}
export const enabled=(S,v)=>!S.muted.includes(v.project||v.id)
export function createPlot(D,S,c,world){
 let lineHits=[]
 function lines(V){
   lineHits=[]
   const {opacity,proj,reset,s,z,visible,screen,block,hits}=V
   const focus=S.choice?.project||S.choice?.id
   const included=v=>opacity(layerOf(v))&&enabled(S,v)
   const roads=D.roads.filter(included)
   const future=D.future.filter(included).reverse()
   const ramps=opacity('ramps')?D.ramps.filter(p=>S.dirs.includes(p.kind)&&enabled(S,D.roadById[p.road])):[]
   // At shared stops draw the focused route, or the first visible project.
   const stops=new Map()
   for(const st of D.futureStops){
    if(!included(st))continue
    const key=[st.code,st.lat,st.lng].join(',')
    if(!stops.has(key)||st.project===focus)stops.set(key,st)
   }
   const stations=[...stops.values()]
   const railSize=Math.max(3,Math.min(6,z-8.8)),roadSize=Math.max(3.3,Math.min(7,4.6+(z-12)*.8))
   const path=(p,width,color,dashes=[])=>{
     c.lineWidth=width/s;c.strokeStyle=color;c.setLineDash(dashes.map(x=>x/s));c.stroke(p)
   }
   proj(c)
   for(const v of roads){
     c.globalAlpha=opacity(v.type)
     path(v.p,roadSize+2.6,'#fff')
     path(v.p,roadSize+(focus===v.id?2:0),colors[v.type])
   }
   if(z>=13.25)for(const v of ramps){
     c.globalAlpha=opacity('ramps')*.87
     path(v.p,3.5,'#fff');path(v.p,2,colors[v.kind])
   }
   c.globalAlpha=1;reset(c)
   V.network={roads,future,ramps,stations,focus,railSize}
 }
 function rail(V){
   const {opacity,proj,reset,s,z,visible,screen,block,hits}=V
   const {roads,future,stations,focus,railSize}=V.network
   proj(c)
   for(const v of future){
     const g=stages[v.stage],weight=railSize+(focus===v.id?2.2:0)
     c.globalAlpha=opacity(v.stage)
     c.setLineDash([]);c.strokeStyle='white';c.lineWidth=(weight+2.8)/s;c.stroke(v.p)
     c.setLineDash(g.dash.map((x,i)=>(x+(i%2?Math.max(0,weight-4):0))/s));c.strokeStyle=g.color;c.lineWidth=weight/s;c.stroke(v.p)
   }
   c.setLineDash([]);reset(c)
   const bounds=c.canvas.getBoundingClientRect()
   for(const v of [...future,...roads]){
     const anchors=[]
     for(const path of v.plot){
       let prev=null
       for(const q of path){
         const [x,y]=screen(q)
         if(prev){
           const [a,b]=prev
           if(Math.max(x,a)>-12&&Math.max(y,b)>-12&&Math.min(x,a)<bounds.width+12&&Math.min(y,b)<bounds.height+12){
             lineHits.push({x,y,a,b,v})
             if(visible(x,y,-14))anchors.push([x,y])
           }
         }
         prev=[x,y]
       }
     }
     v.anchors=anchors
   }
   for(const st of stations){
    const v=D.projectById[st.project]
    if(z<13.1&&v.paths.length&&focus!==v.id)continue
    const [x,y]=screen(st.xy)
    if(!visible(x,y))continue
    const r=v.paths.length?(z>14?5:3.4):6.4
    c.globalAlpha=opacity(v.stage)
    c.fillStyle='white';c.lineWidth=2.2;c.strokeStyle=stages[v.stage].color
    c.save();c.translate(x,y);c.rotate(Math.PI/4);c.beginPath();c.rect(-r,-r,2*r,2*r);c.fill();c.stroke();c.restore()
    block(x,y,r+2,r+2);hits.push({x,y,r:10,v:st})
   }
   c.globalAlpha=1
 }
 function labels(V){
   const {opacity,z,visible,screen,block,hits,overlaps,round,label}=V
   const {roads,future,ramps,stations,focus}=V.network
   function tag(name,x,y,v,color,solid=false,vertical=false){
     const a=6.25*name.replace(/[A-Za-z0-9・· ]/g,'').length+3.65*((name.match(/[A-Za-z0-9・· ]/g)||[]).length)+7
     const positions=vertical?[[-23,0],[23,0],[-13,a+7],[13,-a-7]]:[[0,0],[-17,0],[17,0]]
     for(const [dy,dx] of positions){
       let px=x+dx,py=y+dy
       if(overlaps(px,py,a+3,13)||!visible(px-a,py,-4)||!visible(px+a,py,-4))continue
       round(c,px-a,py-10.5,a*2,21,6,solid?color:'#fff',solid?'#fff':color)
       label(name,px,py+.4,12,solid?'#fff':color,700,0)
       block(px,py,a+4,14);hits.push({x:px,y:py,r:11,ww:a,v});return true
     }
   }
   c.globalAlpha=opacity('ramps')
   const each=new Map()
   for(const p of ramps){
     const [x,y]=screen(p.xy)
     if(!visible(x,y,45))continue
     if(z<13.5){
       let key=p.road+':'+p.name
       if(!each.has(key))each.set(key,[])
       each.get(key).push(p);continue
     }
     const color=colors[p.kind],r=z>=14.5?10:8.5
     round(c,x-r,y-r,2*r,2*r,r,color,'#fff')
     label(p.kind[0],x,y+.5,12,'white',700,0)
     block(x,y,r,r);hits.push({x,y,r:11,v:p})
   }
   for(const [,group] of each){
     const v=group[0],road=D.roadById[v.road]
     let [x,y]=screen(v.xy)
     if(z<11.5&&road.id.startsWith('C'))continue
     if(overlaps(x,y,5,5))continue
     round(c,x-4.5,y-4.5,9,9,2,'#253549','#fff')
     hits.push({x,y,r:10,v:{...v,cluster:true}});block(x,y,5,5)
     if(v.name!==road.name)tag(v.name.replace('交流道',''),x,y,{...v,cluster:true},'#2a3b50',false,true)
   }
   for(const v of [...future].reverse().concat(roads).sort((a,b)=>Number(focus===b.id)-Number(focus===a.id))){
     const rail=v.type==='future',color=rail?stages[v.stage].color:colors[v.type]
     if(z<11.6&&v.id.startsWith('C'))continue
     c.globalAlpha=opacity(layerOf(v))
     const coords=v.anchors||[]
     const name=rail?v.short+(v.forecast&&z<13.25?' · '+v.forecast.short:''):v.name
     const step=Math.max(1,Math.floor(coords.length/30))
     for(let j=0;j<coords.length;j+=step){
        let [x,y]=coords[(Math.floor(coords.length/2)+j)%coords.length]
        if(tag(name,x,y,v,color,true))break
     }
   }
   for(const st of stations){
     const v=D.projectById[st.project]
     if(v.paths.length&&z<(v.id===focus||st.forecast?13.1:14))continue
     const [x,y]=screen(st.xy)
     if(!visible(x,y))continue
     c.globalAlpha=opacity(v.stage)
     const name=v.paths.length?(st.code||st.name):(st.code+' '+st.name)
     const labelName=z>=15&&v.paths.length&&st.name.length<=6?name+' '+st.name:name
     const shown=st.forecast&&(tag(labelName+' · '+st.forecast.short,x,y,st,stages[v.stage].color,false,true)||
       tag(name+' · '+st.forecast.short.replace(/預計 | /g,''),x,y,st,stages[v.stage].color,false,true))
     if(!shown)tag(name,x,y,st,stages[v.stage].color,false,true)
   }
   c.globalAlpha=opacity('ramps')
   if(z>=14)for(const v of ramps){
     let [x,y]=screen(v.xy)
     if(visible(x,y))tag(v.name.replace(/交流道$/,'')+v.kind,x,y,v,colors[v.kind],false,true)
   }
   c.globalAlpha=1
 }
 function hit(p){
   let min=9,result
   for(const {x,y,a,b,v} of lineHits){
     const dx=x-a,dy=y-b
     const t=Math.min(1,Math.max(0,((p.x-a)*dx+(p.y-b)*dy)/(dx*dx+dy*dy||1)))
     const dist=Math.hypot(p.x-a-dx*t,p.y-b-dy*t)
     if(dist<min){min=dist;result=v}
   }
   return result
 }
 return {lines,rail,labels,hit}
}

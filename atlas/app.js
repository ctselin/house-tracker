import {stages,stageKeys,unapproved,layerOf,sample,roadKey} from './transport.js'
import {layerKeys as keys,restoreLayers,serializeLayers,setStage,reconcileStages} from './rail-layers.js'
import {isTransit,description,transitUI,searchTags} from './navigator.js'
import {icon} from './icons.js'
import {walkRoutes,walkText} from './walk.js?v=23'
import {load,loadLabels,renderer,contains} from './paint.js?v=26'
import {baseLayer} from './base-layer.js?v=26'
const el=id=>document.getElementById(id), $$=s=>[...document.querySelectorAll(s)]
const mobile=()=>matchMedia('(max-width:760px)').matches
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const link=(url,label)=>/^https:\/\//.test(url)?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`:''
const storage='homeatlas-v1', bookmarks='homeatlas-places'
const embedded=window.parent!==window&&new URLSearchParams(location.search).get('embed')==='tracker'
// Remove only obsolete map credentials. No family settings or records are involved.
if(!embedded){
 try{localStorage.removeItem('homeatlas-browser-key');sessionStorage.removeItem('homeatlas-tab-key')}catch{}
}
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
let timer
function toast(msg,ms=2650){
 clearTimeout(timer);el('toast').textContent=msg;el('toast').hidden=false
 timer=setTimeout(()=>el('toast').hidden=true,ms)
}
function modal(title,html){
 el('heading').textContent=title;el('body').innerHTML=html;el('body').scrollTop=0
 if(!el('dialog').open)el('dialog').showModal()
}
const D=await load().catch(()=>{modal('圖資載入失敗','<p>請檢查網路後重新整理。</p><button class="primary" id="retry">重新載入</button>');el('retry').onclick=()=>location.reload()})
if(!D)throw Error('無法載入圖資')
const defs={
 base:['底圖','map','#3c68d3','#eaf1ff',90],
 mrt:['營運中捷運','train','#245ee1','#e7efff',100],
 zones:['重劃區','land','#8c4cd3','#f2eafe',80],
 districts:['行政區界','district','#52677e','#eaf0f5',65],
 parks:['公園綠地','tree','#168957','#e4f6ee',0],
 markets:['市場','shop','#dc7026','#fff0e2',0],
 ...Object.fromEntries(stageKeys.map(k=>[k,[stages[k].label,'future',stages[k].color,stages[k].soft,100]])),
 freeway:['高速公路','freeway','#186244','#def4e9',0],
 express:['快速道路','express','#ba501c','#fff0d9',0],
 ramps:['匝道出入口','ramp','#374965','#ebf0f8',0],
 pin:['地圖選點','pin','#305fe6','#eaf0ff',0]
}
const allIds=D.lines.map(l=>l.id)
function defaults(){return Object.fromEntries(keys.map(k=>[k,{on:!!defs[k][4],o:defs[k][4]||95}]))}
const stored=read(storage,{})
const S={layers:defaults(),ids:allIds.slice(),featured:stored.featured!==false,choice:null,radius:0,measure:[],measuring:false,small:true,muted:stored.muted||[],dirs:stored.dirs||['入口','出口']}
const hash=new URLSearchParams(location.hash.slice(1))
const lat=+hash.get('lat'),lng=+hash.get('lng'),level=+hash.get('z'),shared=lat>24.6&&lat<25.5&&lng>121&&lng<122.2&&level>=10&&level<=18
restoreLayers(S.layers,stored,shared?hash:null)
if(stored.ids)S.ids=allIds.filter(k=>stored.ids.includes(k))
if(shared){
 if(hash.has('r'))S.ids=allIds.filter(k=>hash.get('r').split(',').includes(k))
 S.featured=hash.get('f')!=='0'
 for(const k of ['muted','dirs'])if(hash.has(k))S[k]=hash.get(k).split(',').filter(Boolean)
}
reconcileStages(S,D)
let favs=read(bookmarks,[])
const save=()=>{try{localStorage.setItem(storage,JSON.stringify({layers:S.layers,ids:S.ids,featured:S.featured,muted:S.muted,dirs:S.dirs}))}catch{}}
const map=L.map('map',{zoomControl:false,attributionControl:false,zoomSnap:.25,zoomDelta:.5,wheelPxPerZoomLevel:92,minZoom:10,maxZoom:18,zoomAnimation:false,fadeAnimation:false,markerZoomAnimation:false,maxBounds:[[24.65,121.07],[25.42,122.12]],maxBoundsViscosity:.93}).setView([25.049,121.52],12.5)
// Street tiles, then the transit canvas, then house markers and popups.
const linesPane=map.createPane('lines')
linesPane.style.zIndex=350;linesPane.style.pointerEvents='none'
linesPane.append(el('drawing'))
const streetsFailed=()=>toast('部分街道圖資載入失敗，請重新整理再試。')
const streets=baseLayer(L,ok=>{if(!ok)streetsFailed()})
const painter=renderer(map,el('drawing'),D,S)
const coord=v=>[v.lat,v.lng]
const format=n=>n<1000?Math.round(n)+' 公尺':(n/1000).toFixed(n>=10000?1:2)+' 公里'
const distance=(v,w)=>map.distance(coord(v),coord(w))
function around(center,z,detail=false){
 const size=map.getSize(),side=mobile()||document.body.classList.contains('folded')?0:el('panel').offsetWidth+22
 const dx=mobile()?0:(detail&&size.x>1050?side-340:side)/2
 const dy=mobile()?(detail?-Math.min(135,size.y*.17):-15):0
 z=Math.max(10,Math.min(18,z))
 const p=map.project(center,z).subtract([dx,dy])
 map.setView(map.unproject(p,z),z,{animate:false})
}
function home(){closeDetail();around([25.050,121.522],mobile()?12.25:innerWidth<1070?12.25:12.75)}
if(shared)map.setView([lat,lng],level);else home()
function scale(){
 const m=156543.03392*Math.cos(map.getCenter().lat*Math.PI/180)/2**map.getZoom()
 let d=[10,20,50,100,200,500,1000,2000,5000,10000].filter(n=>n/m<95).pop()||10
 el('scale').textContent=d>=1000?d/1000+' km':d+' m'
 el('scale').style.width=Math.max(38,d/m)+'px'
}
map.on('move',painter.move)
map.on('resize',painter.draw)
map.on('zoom resize',scale)
new ResizeObserver(()=>map.invalidateSize({pan:false})).observe(el('stage'))
function tile(k){const [,name,tone,soft]=defs[k];return `<span class="tile" style="--tone:${tone};--soft:${soft}">${stages[k]?sample(k):icon(name)}</span>`}
function sw(checked,title,attr){
 return `<button type="button" class="switch" role="switch" aria-checked="${checked}" aria-label="${esc(title)}" ${attr}></button>`
}
function legend(){
 nav.legend()
 el('legend').hidden=(!S.layers.mrt.on&&el('networkKey').hidden)||S.measuring
 el('legendTitle').hidden=!S.layers.mrt.on
 el('lines').hidden=!S.layers.mrt.on
 el('legend').classList.toggle('small',S.small)
 el('legendTitle').setAttribute('aria-expanded',!S.small)
 el('lines').innerHTML=D.lines.map(l=>`<button data-line="${l.id}" aria-pressed="${S.ids.includes(l.id)}"><span class="swatch" style="--color:${l.color}"></span>${l.name}</button>`).join('')
}
function refresh(){
 const pending=unapproved.some(k=>S.layers[k].on)
 el('layers').innerHTML=['base','mrt',...stageKeys,'freeway','express','ramps','zones','districts','parks','markets'].map(k=>{
  const [name]=defs[k],{on,o}=S.layers[k]
  const head=k===stageKeys[0]?`<div class="planHead"><h3>未來捷運</h3><button data-action="pending">${pending?'隱藏':'顯示'}未核准</button><button data-options="future">全部路線</button></div>`:''
  return `${head}<div class="layer${stages[k]?' stageLayer':''}" ${stages[k]?`style="--blue:${stages[k].color}"`:''}><div class="row">
   <button data-options="${k}" aria-label="${name}設定">${tile(k)}</button>
   <button class="rowTitle" data-options="${k}">${name}${stages[k]?`<small aria-hidden="true">${D[k].length}</small>`:''}${k==='base'?'':icon('down')}</button>
   ${k==='base'?'<span class="basePick">街道地圖</span>':sw(on,name,`data-layer="${k}"`)}
  </div>${on?`<div class="line"><input aria-label="${name}不透明度" data-slider="${k}" type="range" min="0" max="100" value="${o}" style="--pc:${o}%"><output>${o}%</output></div>`:''}</div>`
 }).join('')
 const n=keys.slice(1).filter(k=>S.layers[k].on).length
 el('pill').textContent=n
 const plans=stageKeys.some(k=>S.layers[k].on)
 for(const b of $$('[data-preset]'))b.classList.toggle('active',b.dataset.preset==='road'?(S.layers.freeway.on&&S.layers.express.on&&S.layers.ramps.on&&!S.layers.mrt.on&&!plans):((S.layers.mrt.on||plans)&&!S.layers.freeway.on&&!S.layers.express.on&&!S.layers.ramps.on))
 legend();paint()
}
function paint(){
 streets.setOpacity(S.layers.base.o/100)
 painter.draw()
}
el('layers').oninput=e=>{
 const r=e.target,k=r.dataset.slider;if(!k)return
 const wasVisible=S.layers[k].o>0
 S.layers[k].o=+r.value;r.style.setProperty('--pc',r.value+'%');r.nextElementSibling.value=r.value+'%'
 paint();save()
 if(k==='building'&&wasVisible!==(S.layers[k].o>0)&&S.choice&&!isTransit(S.choice.type))detail()
}
function ensure(k){
 const a=S.layers[k];if(!a)return
 a.on=true;if(!a.o)a.o=100
}
function toggle(k){
 const a=S.layers[k]
 if(stages[k])setStage(S,D,k,!a.on)
 else if(a.on)a.on=false
 else{ensure(k);if(k==='mrt'&&!S.ids.length)S.ids=allIds.slice()
  if(k==='ramps'&&!S.dirs.length)S.dirs=['入口','出口']
  if(roadKey(k))S.muted=S.muted.filter(id=>!D[k].some(v=>v.id===id))
  if(k==='ramps')S.muted=S.muted.filter(id=>!D.roadById[id])}
 if(S.choice&&layerOf(S.choice)===k)closeDetail()
 refresh();save()
 if(k==='building'&&S.choice&&!isTransit(S.choice.type))detail()
}
function togglePending(){
 const on=!unapproved.some(k=>S.layers[k].on)
 for(const k of unapproved)setStage(S,D,k,on)
 if(!on&&unapproved.includes(S.choice?.stage))closeDetail()
 refresh();save()
}
function toggleLine(id){
 if(S.ids.includes(id))S.ids=S.ids.filter(n=>n!==id)
 else{S.ids.push(id);ensure('mrt')}
 S.layers.mrt.on=S.ids.length>0
 refresh();save()
 if(el('dialog').open)routes()
}
function routes(){
 modal('捷運路網',`<p>選擇要顯示的路線。點路線名稱可查看沿線車站。</p><div class="filter"><button data-route="all">顯示全部</button><button data-route="none">全部關閉</button></div>`+D.lines.map(l=>`<div class="lineRow"><button class="item" data-stops="${l.id}"><span class="swatch" style="--color:${l.color}"></span>${l.name}<small>${l.stations.length} 站</small></button>${sw(S.layers.mrt.on&&S.ids.includes(l.id),l.name,`data-line="${l.id}"`)}</div>`).join(''))
}
function options(k){
 if(isTransit(k)||stages[k]){nav.list(k);return}
 if(k==='base'){
  modal('街道地圖',`<p>底圖使用 OpenStreetMap。拖曳底圖下方的滑桿可淡化街道，讓其他圖層更清楚。</p>`)
 }else if(k==='mrt')routes()
 else browse(k)
}
const regions=[
 ['雙北市區','臺北市與新北市中心',25.05,121.522,12.75],
 ['臺北市','12 個行政區',25.083,121.548,11.75],
 ['新北市','29 個行政區',25.014,121.543,11],
 ['基隆市','7 個行政區',25.123,121.734,12.75],
 ['北北基全區','臺北、新北、基隆',24.986,121.643,10.5]
]
function regionsDialog(){
 modal('切換區域',regions.map(([name,desc],i)=>`<button class="item" data-region="${i}">${tile('base')}<span>${name}<span class="meta">${desc}</span></span></button>`).join('')+`<button class="item" data-options="districts">${tile('districts')}瀏覽 48 個行政區</button>`)
}
const normalize=v=>String(v||'').replaceAll('臺','台').replace(/[\s·/（）()、]/g,'').toLowerCase()
const describe=v=>isTransit(v.type)?description(v,D):v.type==='mrt'?v.services.map(t=>t.code+' '+t.line).join(' · '):[v.city,v.district,v.type==='zones'?(v.approx?'概略點位':v.kind):defs[v.type][0]].filter(Boolean).join(' ')
const searchData=D.places.map(p=>[p,normalize(p.name),normalize([...searchTags(p,D),p.city,p.district,p.name,p.address,p.kind,p.aliases?.join(' '),p.services?.map(s=>s.code+s.line).join(' '),p.type==='zones'?'重劃區':null].join(' '))])
function find(q){
 q=normalize(q)
 let matches=searchData.filter(([p,name,text])=>text.includes(q)||p.type==='mrt'&&q===name+'站')
 const rank=([p,n,t])=>n===q||normalize(p.code)===q?0:n===q.replace(/站$/,'')?1:n.startsWith(q)?2:n.includes(q)?3:t.startsWith(q)?4:5
 matches.sort((a,b)=>rank(a)-rank(b))
 return matches.map(m=>m[0])
}
let items=[],suggestions=[],category='',city='',filterQ=''
function rows(vs,attr){
 return vs.map((v,i)=>`<button class="item" ${attr}="${i}">${tile(layerOf(v))}<span>${esc(v.name)}<span class="meta">${esc(describe(v))}</span></span></button>`).join('')||'<p class="meta" style="padding:8px">找不到相符地點，請換個關鍵字。</p>'
}
function search(){
 const q=el('query').value.trim()
 suggestions=q?find(q).slice(0,32):[D.zones[0],D.zones[1],D.zones[2],D.stations.find(v=>v.name==='台北車站'),D.districts.find(v=>v.name==='板橋區')]
 if(/^\d+(\.\d+)?\s*[,， ]\s*\d+(\.\d+)?$/.test(q)){
   let [lat,lng]=q.split(/[,，\s]+/).map(Number)
   if(lat>24.65&&lat<25.42&&lng>121.07&&lng<122.12)suggestions=[{type:'pin',lat,lng,name:'指定座標'}]
 }
 el('matches').innerHTML=(q?'':'<div class="meta" style="padding:0 10px">常用地點</div>')+rows(suggestions,'data-suggestion')
 el('matches').scrollTop=0;el('matches').hidden=false;el('clear').hidden=!q
}
function dismissSearch(){
 el('matches').hidden=true;el('query').blur()
}
el('query').oninput=el('query').onfocus=search
el('query').onkeydown=e=>{
 if(e.key==='Enter'&&suggestions.length)select(suggestions[0])
 if(e.key==='ArrowDown'){e.preventDefault();el('matches').querySelector('button')?.focus()}
}
function browse(k,keep=false){
 if(!keep){category=k;city='';filterQ=''}
 const isZ=k==='zones'
 modal(isZ?'重劃區與開發區':defs[k][0],`${isZ?`<div class="filter"><button data-feature="1" class="${S.featured?'active':''}">重點 ${D.zones.filter(z=>z.featured).length} 區</button><button data-feature="0" class="${S.featured?'':'active'}">全部 ${D.zones.length} 區</button></div><p>紫色色塊為市府圖資範圍，菱形為概略位置。包含市地重劃、區段徵收與部分規劃案。</p>`:''}
  <div class="filter">${['','臺北市','新北市','基隆市'].map(n=>`<button class="${city===n?'active':''}" data-city="${n}">${n||'全區'}</button>`).join('')}</div>
  <input class="field" id="listQ" value="${esc(filterQ)}" placeholder="輸入地名或行政區" aria-label="篩選清單"><div id="matchesCount" class="meta"></div><div id="list"></div>`)
 el('listQ').oninput=()=>{filterQ=el('listQ').value;updateList()};updateList()
}
function updateList(){
 const q=normalize(filterQ)
 items=D[category].filter(v=>(!city||v.city===city)&&(category!=='zones'||!S.featured||v.featured)&&normalize([v.name,v.district,v.address,v.kind,v.aliases].join(' ')).includes(q))
 if(category==='parks'||category==='markets')items.sort((a,b)=>distance(a,map.getCenter())-distance(b,map.getCenter()))
 el('matchesCount').textContent=items.length+' 筆'+(['parks','markets'].includes(category)?' · 依與地圖中心的距離排序':'')
 el('list').innerHTML=rows(items,'data-item');el('list').scrollTop=0
}
function closeDetail(){
 S.choice=null;S.radius=0;el('detail').hidden=true;painter.draw()
}
function nearest(v,vs){
 let closest=Infinity,near=null
 for(let p of vs){
  const d=distance(v,p);if(d<closest){closest=d;near=p}
 }
 return [near,closest]
}
let nearItems=[]
function walkLabel(m){
 const [time,meters]=walkText(m).split(' · ')
 return `<strong>${esc(time)}<small>${esc(meters)}</small></strong>`
}
async function walkingDetail(v,target){
 const building=S.layers.building.on&&S.layers.building.o>0
 let routes
 try{
  routes=await walkRoutes(v,{muted:S.muted})
 }catch{
  target.textContent='步行路網載入失敗，請稍後再試。'
  return
 }
 if(!target.isConnected||S.choice!==v)return
 const group=list=>{
  if(!list.length)return '<p class="meta">5 公里內未取得步行路線</p>'
  return `<div class="walkSection">${list.map(s=>{
   const p=s.project?D.futureStops.find(p=>p.project===s.project&&p.code===s.code):D.stations.find(p=>p.name===s.name)
   if(!p)return ''
   const index=nearItems.push(p)-1
   const name=esc(s.name)+(s.project||s.name.endsWith('站')?'':'站')
   const where=s.project?'概略站位':s.exit||'概略站位'
   const phase=s.project?'building':'mrt'
   return `<button class="near stationRow ${phase}" data-near="${index}"><span>
    <b>${name}</b><small>${esc(s.code)} · ${esc(where)}</small>${s.forecast?`<small>${esc(s.forecast)}</small>`:''}</span>${walkLabel(s.distanceMeters)}</button>`
  }).join('')}</div>`
 }
 target.innerHTML=`<h3>營運中</h3>${group(routes.operating)}${building?`<h3>興建中</h3>${group(routes.building)}`:''}`
}
const favId=v=>v.lat.toFixed(6)+','+v.lng.toFixed(6)
const where=v=>D.districts.find(d=>contains(d.geometry,v.lng,v.lat))
const nav=transitUI({D,S,el,esc,link,modal,select,save,refresh,ensure,tile,sw,closeDetail,coord,map,mobile,where,format,distance})
function detail(){
 if(isTransit(S.choice.type))return nav.detail(S.choice)
 const v=S.choice,loc=where(v)
 let title=v.name||'地圖選點',desc=v.address||''
 if(v.type==='zones')desc=(v.approx?'概略點位，未繪製界線。':'')+v.description
 if(v.type==='mrt')desc=v.services.map(s=>s.code+' '+s.line).join('、')
 if(v.type==='districts')desc='以行政區內代表點估算周邊距離。'
 if(v.type==='pin')desc=favId(v).replace(',',', ')
 const area=loc?loc.city+' '+loc.name:''
 const keep=favs.some(a=>a.id===favId(v))
 const near=[D.parks,D.markets].map(vs=>nearest(v,vs))
 if(S.layers.ramps.on){
  const options=D.ramps.filter(p=>S.dirs.includes(p.kind)&&!S.muted.includes(p.road)&&!p.name.includes('系統')&&!p.name.includes('轉接道'))
  for(const kind of S.dirs){
   const subset=options.filter(p=>p.kind===kind)
   if(subset.length)near.push(nearest(v,subset))
  }
 }
 nearItems=near.map(a=>a[0])
 const ref=embedded&&window.homeAtlas?.qiyan?.()
 el('detail').innerHTML=`<div class="between"><span class="meta">${esc(area)} · ${esc(v.kind||defs[v.type][0])}</span><button class="close" data-action="dismiss" aria-label="關閉資訊">${icon('close')}</button></div>
  <h2>${esc(title)}</h2><p class="more">${esc(desc)} ${v.url?link(v.url,'查看公告'):''}</p>
  <div class="between"><strong style="font-size:14px">步行到捷運</strong><span class="meta">沿路網估算</span></div>
  <div id="walkStops" aria-live="polite">正在查詢步行路線…</div>
  ${ref?`<div class="near homeRef"><span>老家到奇岩站<small>${esc(ref.exit)} 號出口</small></span>${walkLabel(ref.distanceMeters)}</div>`:''}
  <p class="walkHint">每分鐘 60–80 公尺，不含等紅燈或進站時間。</p>
  <div class="between"><strong style="font-size:14px">最近設施</strong><span class="meta">直線距離</span></div>
  ${near.map(([p,d],i)=>{
    const [,symbol,tone]=defs[layerOf(p)]
    const name=esc(p.name)+(p.type==='ramps'?p.kind:'')
    return `<button class="near" data-near="${i}"><span style="color:${tone}">${icon(symbol)}</span><span>${name}</span><strong>${format(d)}</strong></button>`
  }).join('')}
  ${nearItems.some(p=>p.kind==='入口'||p.kind==='出口')?'<p class="meta">匝道距離量到主線交接處，實際車程依道路動線而定。</p>':''}
  <div class="filter" style="align-items:center;padding:7px 0"><span class="meta">半徑　</span>${[500,800,1000].map(n=>`<button data-radius="${n}" class="${S.radius===n?'active':''}">${n} m</button>`).join('')}</div>
  <div class="foot"><button class="${keep?'soft':'outline'}" data-action="favorite">${icon('bookmark')}${keep?'已收藏':'收藏'}</button><button class="primary" data-action="share">複製地點連結</button></div>`
 el('detail').hidden=false;el('detail').scrollTop=0
 walkingDetail(v,el('walkStops'))
}
function fold(){if(mobile())el('panel').classList.remove('open');else document.body.classList.add('folded')}
function expand(){if(mobile())el('panel').classList.add('open');document.body.classList.remove('folded');closeDetail();dismissSearch()}
function select(v,focus=true){
 if(!v)return
 if(embedded)map.closePopup()
 if(S.measuring)measurement(false)
 el('dialog').close();dismissSearch();el('query').value='';el('clear').hidden=true;el('panel').classList.remove('open')
 S.choice=v;S.radius=0
 if(isTransit(v.type))nav.show(v);else ensure(v.type)
 if(v.type==='mrt')for(const l of v.services)if(!S.ids.includes(l.id))S.ids.push(l.id)
 if(v.type==='zones'&&!v.featured)S.featured=false
 refresh();save();detail()
 if(v.cluster){
    around(coord(v),15.75,true)
 }else if(focus&&v.paths?.length){
   const bounds=L.latLngBounds(v.paths.flat().map(([lng,lat])=>[lat,lng]))
   const padX=mobile()?46:innerWidth>=1050?760:390
   const padY=mobile()?Math.min(350,innerHeight*.5):140
   const z=Math.min(16,Math.max(10,map.getBoundsZoom(bounds,false,L.point(padX,padY))))
   around(bounds.getCenter(),z,true)
 }else if(focus){
   let z=v.type==='districts'?12.75:v.type==='zones'?14.25:15.25
   if(v.type==='ramps')z=16.5
   if(v.geometry){
     let bounds=L.geoJSON(v.geometry).getBounds()
     z=Math.min(16,map.getBoundsZoom(bounds,false,L.point(mobile()?40:(innerWidth>=1120?680:330),mobile()?Math.min(330,innerHeight*.44):100)))
     z=Math.max(10.5,z)
   }
   around(coord(v),z,true)
 }else if(!v.paths?.length){
   const p=map.latLngToContainerPoint(coord(v))
   const r=el('detail').getBoundingClientRect()
   if(mobile()||p.x>r.left-10&&p.y>r.top-35)around(coord(v),map.getZoom(),true)
 }
 painter.draw()
}
function favorite(){
 const v=S.choice,id=favId(v)
 if(favs.some(a=>a.id===id))favs=favs.filter(a=>a.id!==id)
 else{
   let name=v.name
   if(v.type==='pin'){
     modal('收藏地點',`<form id="favForm"><input id="favName" class="field" required maxlength="45" aria-label="地點名稱" value="${esc((where(v)?.name||'')+'看房點 '+(favs.length+1))}"><button class="primary">儲存到我的收藏</button></form>`)
     el('favForm').onsubmit=e=>{e.preventDefault();favs.push({id,name:el('favName').value.trim()||'看房點',lat:v.lat,lng:v.lng,type:'pin'});el('dialog').close();persistFav()};return
   }
   favs.push({id,name,type:v.type,lat:v.lat,lng:v.lng})
 }
 persistFav()
}
function persistFav(){try{localStorage.setItem(bookmarks,JSON.stringify(favs))}catch{toast('無法儲存在此瀏覽器')}detail()}
function favorites(){
 items=favs.map(v=>D.places.find(a=>a.type===v.type&&a.name===v.name&&favId(a)===v.id)||v)
 modal('我的收藏',`<p>${items.length?'收藏只保存在這台裝置的瀏覽器。點選地點後再按「已收藏」即可移除。':'點選地圖上的位置，再按「收藏」即可加入。收藏保存在這個瀏覽器。'}</p>`+(items.length?rows(items,'data-item'):''))
}
function measurement(on){
 S.measuring=on;S.measure=[];el('panel').classList.remove('open')
 document.body.classList.toggle('measuring',on)
 $$('[data-action="measure"]').forEach(b=>b.classList.toggle('active',on))
 if(on)closeDetail()
 showDistance();legend()
}
function showDistance(){
 const pts=S.measure
 el('measure').hidden=!S.measuring
 let length=pts.slice(1).reduce((d,v,i)=>d+distance(v,pts[i]),0)
 el('measure').innerHTML=`<b>${pts.length<2?(pts.length?'請點選下一點':'點選地圖開始測距'):'總長 '+format(length)}</b>${pts.length?'<button data-action="undo">復原</button>':''}<button class="soft" data-action="end">結束</button>`
 painter.draw()
}
function info(){
 const sourceList=(name,note,sources)=>`<h3>${esc(name)}</h3><p>${esc(note)}</p><div class="sources">${sources.map(a=>link(a.url,a.name)).join('')}</div>`
 modal('圖資說明',`<p>點地圖查看最近設施。捷運依可步行路網距離排序，營運中和興建中各列最多兩站，最遠 5 公里。以每分鐘 60–80 公尺換算，未計等紅燈、進站和臨時改道。其他設施標示直線距離。</p>
 ${sourceList('步行路網與車站出入口','沿 OpenStreetMap 街巷與步道計算到站口的最短路徑。起點與出入口會接到附近道路，可能與實際大門有落差。未有可靠出口的輕軌站和興建中車站採概略站位，施工期間通行狀況可能不同。',[{name:'北捷車站出入口',url:'https://data.taipei/dataset/detail?id=cfa4778c-62c1-497b-b704-756231de348b'},{name:'桃捷車站出入口',url:'https://opendata.tycg.gov.tw/datalist/6a201c67-0019-48c3-ad7a-ba78d19fa2c6'},{name:'© OpenStreetMap contributors · ODbL 1.0',url:'https://www.openstreetmap.org/copyright'}])}
 ${sourceList('底圖與 48 個行政區','街道地圖採用 OpenStreetMap 的道路、綠地與水系。行政區界使用 114 年 3 月 18 日版簡化圖形。',[{name:'© OpenStreetMap contributors · ODbL 1.0',url:'https://www.openstreetmap.org/copyright'},{name:'Geofabrik 臺灣圖資',url:'https://download.geofabrik.de/asia/taiwan.html'},{name:'內政部國土測繪中心 · 鄉鎮市區界線',url:'https://data.gov.tw/dataset/7441'},{name:'政府資料開放授權條款第 1 版',url:'https://data.gov.tw/license'}])}
 ${D.sources.map(({note,sources},i)=>sourceList(['捷運與輕軌 · '+D.lines.length+' 組路線','重劃與開發 · '+D.zones.length+' 案',D.parks.length.toLocaleString()+' 處公園與 '+D.markets.length+' 處市場'][i],note,sources)).join('')}
 ${sourceList('高速公路、快速道路與匝道','使用 OpenStreetMap 主線、匝道單向連接及出口節點整理。限北北基及鄰近路段，含市區高架與快速幹道。點位為匯入或分流處，非導航入口，可能有遺漏。請依現場標誌通行。',D.roadSources)}
 <h3>未來捷運與增站</h3><p>依主管機關公開進度整理，資料檢視日期為 2026 年 12 月 30 日。站名、站碼與走向可能調整。點選計畫可查看資料日期和階段。未來站位為概略位置。</p>
 <div class="sources">${D.future.map(v=>link(v.url,v.name)).join('')}</div>
 <p>本圖非即時資料，供初步選區使用。實際界線及開發進度請以主管機關最新公告為準。興建中車站預設顯示所屬路段的目標工期，有個別標案資料時另列。實際通車時間可能不同。</p>`)
}
async function share(){
 const p=map.getCenter(),q=new URLSearchParams({v:2,muted:S.muted.join(','),dirs:S.dirs.join(','),lat:p.lat.toFixed(6),lng:p.lng.toFixed(6),z:map.getZoom(),l:serializeLayers(S.layers),r:S.ids.join(','),f:+S.featured})
 if(S.choice){q.set('p',favId(S.choice));q.set('t',S.choice.type)}
 const url=location.origin+location.pathname+'#'+q
 try{await navigator.clipboard.writeText(url);toast('已複製地圖連結，包含視角、圖層及選點。')}
 catch{modal('複製目前視角',`<p>連結包含視角、圖層及所選位置。</p><input class="field" id="url" readonly value="${esc(url)}">`);el('url').select()}
}
function locate(){
 if(!navigator.geolocation){toast('此瀏覽器無法使用定位');return}
 toast('正在取得位置…')
 navigator.geolocation.getCurrentPosition(({coords:{latitude:lat,longitude:lng}})=>{
   if(lat<24.65||lat>25.42||lng<121.07||lng>122.12){toast('你的位置在北北基地圖範圍外');return}
   toast('已定位');select({lat,lng,type:'pin',name:'我的位置'})
 },()=>toast('無法定位，請確認瀏覽器已允許使用位置。'),{timeout:9000})
}
map.on('click',e=>{
 if(el('panel').classList.contains('open')){fold();return}
 if(embedded&&window.homeAtlas?.onPlace?.(e.latlng))return
 if(S.measuring){S.measure.push(e.latlng);showDistance();return}
 select(painter.hit(e.containerPoint,e.latlng)||{...e.latlng,type:'pin',name:'地圖選點'},false)
})
const actions={
 fold,expand,pending:togglePending,reset:()=>{S.layers=defaults();S.muted=[];S.dirs=['入口','出口'];S.ids=allIds.slice();S.featured=true;closeDetail();save();refresh();toast('已重設圖層與不透明度')},
 regions:regionsDialog,info,close:()=>el('dialog').close(),locate,home,
 in:()=>map.zoomIn(.75),out:()=>map.zoomOut(.75),
 legend:()=>{S.small=!S.small;legend()},dismiss:closeDetail,share,favorite,favorites,
 clear:()=>{el('query').value='';el('query').focus();search()},
 measure:()=>measurement(!S.measuring),undo:()=>{S.measure.pop();showDistance()},end:()=>measurement(false)
}
document.addEventListener('pointerdown',e=>{if(!el('find').contains(e.target))dismissSearch()})
document.addEventListener('click',e=>{
 const btn=e.target.closest('button')
 if(!btn)return
 const a=btn.dataset
 nav.handle(a)
 if(a.action)actions[a.action]?.()
 if(a.preset)preset(a.preset)
 if(a.layer)toggle(a.layer)
 if(a.line)toggleLine(a.line)
 if(a.options)options(a.options)
 if(a.region){
   const [,,lat,lng,z]=regions[+a.region];el('dialog').close();el('panel').classList.remove('open');closeDetail()
   if(a.region==='0')home();else around([lat,lng],z-(mobile()?.5:0))
 }
 if(a.suggestion)select(suggestions[+a.suggestion])
 if(a.item)select(items[+a.item])
 if(a.near)select(nearItems[+a.near])
 if(a.radius){S.radius=S.radius===+a.radius?0:+a.radius;detail();painter.draw()}
 if(a.city!==undefined){city=a.city;browse(category,true)}
 if(a.feature){S.featured=a.feature==='1';ensure('zones');save();refresh();browse('zones',true)}
 if(a.route){S.ids=a.route==='all'?allIds.slice():[];S.layers.mrt.on=!!S.ids.length;if(S.ids.length)ensure('mrt');refresh();save();routes()}
 if(a.stops){
   const line=D.lines.find(l=>l.id===a.stops)
   items=line.stations.map(s=>D.stations.find(t=>t.name===s.name))
   modal(line.name,`<button class="soft" data-options="mrt">全部路線</button>`+rows(items,'data-item'))
 }
})
el('dialog').addEventListener('click',e=>{
 if(e.target===el('dialog')){
   const r=el('dialog').getBoundingClientRect()
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)el('dialog').close()
 }
})
el('dialog').addEventListener('close',()=>{if(!el('dialog').open)el('body').replaceChildren()})
document.addEventListener('keydown',e=>{
 if(el('dialog').open)return
 if(e.key==='/'&&e.target.tagName!=='INPUT'){e.preventDefault();el('query').focus()}
 if(e.key==='Escape'){
   if(!el('matches').hidden)dismissSearch()
   else if(S.measuring)measurement(false)
   else if(el('panel').classList.contains('open'))fold()
   else closeDetail()
 }
})
const mq=matchMedia('(max-width:760px)')
mq.addEventListener('change',()=>{el('panel').classList.remove('open');document.body.classList.remove('folded');S.small=true;legend()})
if(shared&&hash.get('p')){
 const [lat,lng]=hash.get('p').split(',').map(Number)
 if(lat>=24.65&&lat<25.42&&lng>=121.07&&lng<122.12)select(D.places.find(v=>v.type===hash.get('t')&&favId(v)===hash.get('p'))||{lat,lng,name:'地圖選點',type:'pin'},false)
}
function preset(mode){
 const drive=mode==='road'
 for(const k of ['freeway','express','ramps'])S.layers[k].on=drive
 for(const k of ['mrt',...stageKeys])S.layers[k].on=!drive&&!(mode==='confirmed'&&unapproved.includes(k))
 S.muted=[];S.dirs=['入口','出口'];S.ids=allIds.slice()
 for(const k of ['freeway','express','ramps','mrt',...stageKeys])if(S.layers[k].on)ensure(k)
 closeDetail();refresh();save();if(mobile())fold()
}
streets.addTo(map)
scale();refresh()
// Publish the usable map first, then fill in street names.
async function addDetails(){
 if(!await loadLabels(D))streetsFailed()
 painter.draw()
}
requestAnimationFrame(()=>requestAnimationFrame(addDetails))
const mode=new URLSearchParams(location.search).get('view')
if(['rail','road','confirmed'].includes(mode)){preset(mode);history.replaceState(null,'',location.pathname)}
if(mode==='layers')expand()
if(embedded){
 const clear=()=>{
  if(S.measuring)measurement(false)
  el('panel').classList.remove('open')
  dismissSearch();closeDetail()
 }
 window.homeAtlas={
  map,L,expand,clear,onPlace:null,qiyan:null,
  suspend(){streets.remove();painter.suspend()},
  resume(){streets.addTo(map);painter.resume()},
  refreshHome(){if(S.choice&&!isTransit(S.choice.type))detail()},
  focus(lat,lng,z){clear();around([lat,lng],z)},
  padding(){
   const side=mobile()||document.body.classList.contains('folded')?0:el('panel').offsetWidth+22
   return {paddingTopLeft:[side+42,100],paddingBottomRight:[70,Math.min(135,map.getSize().y*.25)],maxZoom:16}
  }
 }
 window.dispatchEvent(new Event('atlas-ready'))
}

import {stages,stageKeys,layerOf,sample,enabled,roadKey,colors} from './transport.js'
import {setStage,onlyProject,reconcileStages,visibleRoute} from './rail-layers.js'
import {icon} from './icons.js'
export const isTransit=k=>roadKey(k)||k==='future'||k==='ramps'
export const roadName=v=>v.name+(v.kind?' '+v.kind:'')
export function description(v,D){
 if(v.type==='future'){
   const route=v.project?D.projectById[v.project]:v
   return [v.code,v.project?route.name:'',stages[route.stage].label,v.forecast?.text,route.phase].filter(Boolean).join(' · ')
 }
 if(v.type==='ramps')return [D.roadById[v.road].name,v.kind,v.ref?'編號 '+v.ref:'',v.dest?'往'+v.dest:'',v.heading?'主線朝'+v.heading:''].filter(Boolean).join(' · ')
 return v.alt
}
export function searchTags(v,D){
 if(v.type==='ramps')return [v.name+v.kind,v.name.replace('交流道','')+v.kind,'匝道閘道交流道',v.dest,v.ref,D.roadById[v.road].name+v.name]
 if(v.type==='future')return [v.code,v.project?D.projectById[v.project].name:v.short,v.phase,v.aliases?.join(' '),'未來捷運',stages[v.stage].label,v.forecast?.text]
 if(roadKey(v.type))return [v.alt,v.id.startsWith('F')?'國'+v.id.slice(1)+'高速公路':'快速道路',v.id==='C11'?'新北大道':'']
 return []
}
export function transitUI({D,S,el,esc,link,modal,select,save,refresh,ensure,tile,sw,closeDetail,coord,map,mobile,where,format,distance}){
 const visible=v=>visibleRoute(S,v)
 const dot=(color)=>`<b class="spot" style="--tone:${color}"></b>`
 const filter=(attr,title,checked)=>`<button ${attr} class="${checked?'active':''}" aria-pressed="${checked}">${title}</button>`
 let kind='',q='',roadFilter='',rows=[],legendOpen=!mobile()&&innerHeight>670
 function change(on=false){refresh();save();if(on)list(kind,true)}
 function stageFilter(k){
  setStage(S,D,k,!S.layers[k].on)
  if(S.choice?.type==='future'&&!visible(D.projectById[S.choice.project||S.choice.id]))closeDetail()
  change(el('dialog').open&&kind==='future')
 }
 function legend(){
   const hasPlan=stageKeys.some(k=>S.layers[k].on)
   const show=hasPlan||S.layers.ramps.on||S.layers.express.on||S.layers.freeway.on
   const wrap=el('networkKey')
   wrap.hidden=!show||S.measuring
   el('legend').classList.toggle('hasNet',show)
   if(!show)return
   const ramps=S.layers.ramps.on
   wrap.innerHTML=`<button class="keyTitle" data-nav="legend" aria-expanded="${legendOpen}">${icon(hasPlan?'future':'freeway')}${hasPlan?'未來捷運':'道路'}${hasPlan&&ramps?'與匝道':''}圖例 ${icon('down')}</button>`+
    (legendOpen?`<div class="mapKey">${hasPlan?stageKeys.map(k=>`<button title="${stages[k].hint}" aria-pressed="${S.layers[k].on}" data-phase="${k}">${sample(k)}${stages[k].label}</button>`).join(''):''}
     ${['freeway','express'].filter(k=>S.layers[k].on).map(k=>`<button data-options="${k}"><span class="swatch" style="--color:${colors[k]}"></span>${k==='freeway'?'高速公路':'快速道路'}</button>`).join('')}
     ${ramps?['入口','出口'].map(k=>`<button data-dir="${k}" aria-pressed="${S.dirs.includes(k)}"><span class="iconRamp" style="background:${colors[k]}">${k[0]}</span>${k}匝道</button>`).join(''):''}</div>${ramps?'<div class="rampHint">放大可分辨入口與出口</div>':''}`:'')
 }
 function list(k,keep=false){
   if(!keep){roadFilter='';q=''}
   kind=k
   const planned=k==='future'||!!stages[k],access=k==='ramps'
   const title=stages[k]?.label||{future:'未來捷運與增站',ramps:'匝道出入口',freeway:'高速公路',express:'快速道路'}[k]
   let controls=''
   if(stages[k])controls=`<p>${stages[k].hint}${k==='building'?' 點選路線或車站可查看時程與來源。完工後仍需履勘，通車時間另行公告。':''}</p>
    <div class="filter"><button data-only-stage="${k}">只看此階段</button><button data-options="future">全部階段</button></div>`
   else if(planned)controls=`<div class="stageKey">${stageKeys.map(stage=>`<button data-phase="${stage}" aria-pressed="${S.layers[stage].on}">${sample(stage)}${stages[stage].label} <small>${D[stage].length}</small></button>`).join('')}</div>
    <p>依進度開關整組路線，點路線名稱可看核定內容與資料來源。菱形為未通車站位，虛線為路線示意。</p>
    <details class="statusHelp"><summary>核定與規劃有什麼不同？</summary>${stageKeys.map(x=>`<p>${dot(stages[x].color)} ${stages[x].label}　${stages[x].hint}</p>`).join('')}<p>可行性研究通過後仍需綜合規劃等程序。原案核定後若路線變更，仍以修正案審查結果為準。</p></details>`
   if(access)controls=`<div class="filter">${['入口','出口'].map(d=>filter('data-dir="'+d+'"',d+'匝道',S.dirs.includes(d)&&S.layers.ramps.on)).join('')}</div>
   <p>標記為匝道與主線的匯入、分流點。縮小時合併同名匝道，放大可分辨出入口。系統交流道可能只銜接其他快速道路或國道。</p>`
   if(!planned&&!access)controls=`<p>選擇路名定位，開關可個別顯示主線及對應匝道。僅收錄北北基及周邊圖幅內的路段。</p>`
   if(!access)controls+=`<div class="filter"><button data-route-set="all">全部顯示</button><button data-route-set="none">全部隱藏</button>${!planned?'<button data-options="ramps">查匝道</button>':''}</div>`
   modal(title,controls+`<input class="field" id="netQ" type="search" value="${esc(q)}" aria-label="篩選${title}" placeholder="${planned?'路線、工程代碼或站名':access?'交流道、路名或目的地':'路名或編號'}"><div class="meta" id="netCount"></div><div id="netList"></div>`)
   el('netQ').oninput=e=>{q=e.target.value;roadFilter='';update()}
   update()
 }
 const norm=s=>s.replaceAll('臺','台').toLowerCase().replace(/\s/g,'')
 function update(){
   const k=kind,planned=k==='future'||!!stages[k],access=k==='ramps'
   let a=D[k].filter(v=>!q||norm([v.name,...searchTags(v,D),v.stations?.map(s=>s.code+s.name).join('/')].join(' ')).includes(norm(q)))
   if(access){
     a=a.filter(v=>(!roadFilter||v.road===roadFilter)&&S.dirs.includes(v.kind)&&enabled(S,D.roadById[v.road]))
     a.sort((u,v)=>distance(u,map.getCenter())-distance(v,map.getCenter()))
   }
   if(k==='express')a.sort((u,v)=>Number(v.id.startsWith('P'))-Number(u.id.startsWith('P')))
   rows=a
   el('netCount').textContent=a.length+(access?' 個匝道點 · 按距地圖中心遠近排序':planned?' 個計畫與路段':' 條道路')
   let prev=''
   el('netList').innerHTML=a.map((v,i)=>{
     let heading=''
     if(k==='future'&&prev!==v.stage){
      prev=v.stage;heading=`<div class="stageHeading">${sample(prev)} ${stages[prev].label}</div>`
     }
     const color=planned?stages[v.stage].color:colors[access?v.kind:v.type]
     const desc=planned?[v.phase,v.forecast?.text].filter(Boolean).join(' · '):description(v,D)
     return heading+`<div class="lineRow"><button class="item" data-network="${i}">${dot(color)}<span>${esc(roadName(v))}<span class="meta">${esc(desc)}</span></span></button>
      ${access?'':sw(visible(v),v.name,`data-individual="${v.id}"`)}</div>`
   }).join('')||'<p>沒有符合的項目，請調整搜尋條件或圖層。</p>'
 }
 function show(v){
   const t=v.type,p=v.project?D.projectById[v.project]:v
   if(t==='ramps'){
    const rd=D.roadById[v.road]
    ensure('ramps');ensure(rd.type)
    S.muted=S.muted.filter(id=>id!==rd.id)
    if(!S.dirs.includes(v.kind))S.dirs.push(v.kind)
   }else{
    ensure(layerOf(p));S.muted=S.muted.filter(id=>id!==p.id)
   }
 }
 function detail(v){
  const t=v.type,p=v.project?D.projectById[v.project]:v
  const planned=t==='future',access=t==='ramps'
  if(!isTransit(t))return
  let title=roadName(v),meta='',body='',foot=''
  if(planned){
   const state=stages[p.stage]
   meta=`<span class="statusBadge" style="--tone:${state.color}">${state.label}</span>未通車`
   if(v.project)title=esc((v.code||'')+' '+v.name)
   const f=v.forecast
   const timing=f?`<div class="forecast"><strong>${esc(f.text)}</strong>${esc(f.note||'依路段目標估算，個別車站與通車日期仍可能調整。')}<br>${link(f.url,'時程來源')}${f.more?link(f.more,'補充資料'):''}</div>`:''
   body=`${v.project?`<div class="routeName">${esc(p.name)}</div>`:''}${timing}<strong class="phaseTitle" style="color:${state.color}">${esc(p.phase)}</strong>
   <p class="more">${esc(p.description)}</p><p class="source">${esc(p.asOf)}　${[link(p.url,p.source),...(p.sources||[]).map(s=>link(s.url,s.name))].join(' · ')}</p>
   <p class="meta">${esc(p.geometryNote)}</p>`
   foot=`<button class="outline" data-nav="plans">路線清單</button>${p.stations.length?`<button class="soft" data-rail-stations="${p.id}">站點 ${p.stations.length}</button>`:''}<button class="primary" data-just="${p.id}">只看此線</button>`
  }else if(access){
   const rd=D.roadById[v.road],loc=where(v)
   title=esc(v.name+(v.cluster?'':v.kind))
   meta=`${dot(v.cluster?'#253549':colors[v.kind])}${rd.name} · ${esc(loc?loc.city+loc.name:'北部路網')}`
   let others=D.ramps.filter(a=>a.road===v.road&&a.name===v.name&&(v.cluster||a.idx!==v.idx))
   others.sort((a,b)=>distance(a,v)-distance(b,v))
   if(!v.cluster){
    body=`<div class="phaseTitle">${v.kind==='入口'?'匯入':'駛離'}${rd.name}${v.ref?' · '+esc(v.ref):''}</div>
    <p class="more">${v.dest?'標示往 '+esc(v.dest):'未提供目的地，請以現場標誌為準。'}${v.heading?' 主線在此朝'+v.heading+'，按圖面估算。':''}</p>`
   }
   body+=`<p class="meta">${v.cluster?'選擇一個匝道可放大定位。':'標記為主線交接處。'}系統匝道不一定連通平面道路。</p>`
   if(others.length)body+=`<div class="rampList">${others.map(a=>`<button data-ramp="${a.idx}">${dot(colors[a.kind])}${a.kind} ${esc(a.ref)} ${a.dest?'往'+esc(a.dest):''}<small>${a.heading?'主線朝'+a.heading:'—'}</small></button>`).join('')}</div><div class="meta">方位依匝道交接處主線走向估算，請以現場指示為準。</div>`
   foot=`<button class="soft" data-list-ramps="${v.road}">沿線匝道</button><button class="primary" data-action="share">複製地點連結</button>`
  }else{
    meta=dot(colors[t])+(t==='freeway'?'高速公路':'快速道路')
    body=`<strong>${esc(v.alt)}</strong><p class="more">顯示北北基及相鄰地區的主線。地圖收錄此路線 ${D.ramps.filter(a=>a.road===v.id).length} 個匝道交接點。</p>`
    foot=`<button class="outline" data-options="${t}">道路清單</button><button class="soft" data-just="${v.id}">單獨看</button><button class="primary" data-list-ramps="${v.id}">沿線匝道</button>`
  }
  el('detail').innerHTML=`<div class="between"><span class="meta transportType">${meta}</span><button class="close" data-action="dismiss" aria-label="關閉資訊">${icon('close')}</button></div><h2>${title}</h2>${body}<div class="foot transportFoot">${foot}</div>`
  el('detail').hidden=false;el('detail').scrollTop=0
 }
 function handle(a){
   if(a.nav==='legend'){legendOpen=!legendOpen;legend()}
   if(a.nav==='plans')list(S.choice?.stage||'future')
   if(a.onlyStage){
     for(const k of stageKeys)setStage(S,D,k,k===a.onlyStage)
     if(S.choice?.type==='future'&&S.choice.stage!==a.onlyStage)closeDetail()
     el('dialog').close();el('panel').classList.remove('open');change()
     const data=D[a.onlyStage]
     if(data.length===1)select(data[0])
   }
   if(a.phase)stageFilter(a.phase)
   if(a.dir){
    if(S.dirs.includes(a.dir)&&S.layers.ramps.on)S.dirs=S.dirs.filter(x=>x!==a.dir)
    else{ensure('ramps');if(!S.dirs.includes(a.dir))S.dirs.push(a.dir)}
    if(!S.dirs.length)S.layers.ramps.on=false
    if(S.choice?.type==='ramps'&&!S.dirs.includes(S.choice.kind))closeDetail()
    change(el('dialog').open&&kind==='ramps')
   }
   if(a.individual){
    const v=D.projectById[a.individual]||D.roadById[a.individual]
    if(visible(v)){S.muted.push(v.id);if([S.choice?.id,S.choice?.road,S.choice?.project].includes(v.id))closeDetail()}
    else show(v)
    reconcileStages(S,D)
    const pos=el('netList').scrollTop;change(true);el('netList').scrollTop=pos
   }
   if(a.routeSet){
     const all=a.routeSet==='all'
     if(kind==='future'||stages[kind]){
      for(const k of kind==='future'?stageKeys:[kind])setStage(S,D,k,all)
      if(!all&&S.choice?.type==='future'&&!visible(S.choice))closeDetail()
     }else{
      S.layers[kind].on=all
      if(all){
       ensure(kind)
       S.muted=S.muted.filter(id=>!D[kind].some(v=>v.id===id))
      }else if(S.choice?.type===kind)closeDetail()
     }
     change(true)
   }
   if(a.network!==undefined)select(rows[+a.network])
   if(a.just){
     const route=D.projectById[a.just]||D.roadById[a.just]
     show(route)
     if(route.type==='future')onlyProject(S,D,route)
     else S.muted=[...new Set([...S.muted,...D.roads.filter(r=>r.id!==a.just).map(r=>r.id)])]
     select(route)
   }
   if(a.ramp!==undefined)select(D.ramps[+a.ramp])
   if(a.listRamps){
     ensure('ramps');S.dirs=['入口','出口'];change()
     kind='ramps';roadFilter=a.listRamps;q=D.roadById[a.listRamps].name;list('ramps',true)
   }
   if(a.railStations){
     const route=D.projectById[a.railStations]
     rows=D.futureStops.filter(s=>s.project===route.id)
     modal(route.name,`<p>站碼、站名和位置均依目前計畫標示。${route.forecast?'完工時程依所屬路段或標案顯示。':'營運時可能調整。'}</p>`+rows.map((s,i)=>`<button class="item" data-network="${i}"><span class="badge">${esc(s.code)}</span><span>${esc(s.name)}${s.forecast?`<span class="meta">${esc(s.forecast.text)}</span>`:''}</span></button>`).join(''))
   }
 }
 return {show,legend,handle,detail,list}
}

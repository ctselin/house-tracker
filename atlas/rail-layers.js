import {stageKeys,layerOf,enabled} from './transport.js'

// The first two versions stored one opacity for every future line and a list
// of checked phases. Keep old map links and saved settings usable.
const oldOrder=['base','mrt','zones','districts','parks','markets','future','freeway','express','ramps']
export const layerKeys=[...oldOrder.filter(k=>k!=='future'),...stageKeys]
export function restoreLayers(layers,stored,hash){
 function apply(values,phases){
  for(const k of layerKeys){
   const legacy=stageKeys.includes(k)&&!values[k]
   const a=legacy?values.future:values[k]
   if(!a||!Number.isFinite(a.o)||a.o<0||a.o>100)continue
   layers[k]={on:!!a.on&&(!legacy||!phases||phases.includes(k)),o:a.o}
  }
 }
 apply(stored.layers||{},stored.phases)
 if(hash?.has('l')){
  const values={},order=hash.get('v')==='2'?layerKeys:oldOrder
  hash.get('l').split(',').forEach((n,i)=>{
   if(order[i]&&n!=='')values[order[i]]={on:!n.startsWith('-'),o:Math.abs(Number(n))}
  })
  apply(values,hash.get('phases')?.split(','))
 }
 layers.base.on=true
 return layers
}
export const serializeLayers=layers=>layerKeys.map(k=>(layers[k].on?'':'-')+layers[k].o).join(',')
export function setStage(S,D,k,on){
 const a=S.layers[k]
 a.on=on
 if(on){
  if(!a.o)a.o=100
  S.muted=S.muted.filter(id=>D.projectById[id]?.stage!==k)
 }
}
export function onlyProject(S,D,route){
 for(const k of stageKeys)S.layers[k].on=k===route.stage
 S.muted=S.muted.filter(id=>!D.projectById[id])
 for(const v of D[route.stage])if(v.id!==route.id)S.muted.push(v.id)
}
// Per-line switches and the layer switch must agree when the last line is hidden.
export function reconcileStages(S,D){
 for(const k of stageKeys){
  if(S.layers[k].on&&!D[k].some(v=>enabled(S,v)))S.layers[k].on=false
 }
}
export const visibleRoute=(S,v)=>S.layers[layerOf(v)].on&&enabled(S,v)

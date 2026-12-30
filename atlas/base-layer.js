import {createBase} from './basemap.js?v=26'
// Leaflet moves and scales finished tiles itself. All street drawing happens in
// a worker, so dragging and zooming never wait for it.
export function baseLayer(L,onLoaded){
 const pending=new Map()
 let worker=null,local=null,serial=0,running=false
 const ratio=()=>devicePixelRatio>1?2:1.5
 function put(tile,source){
  tile.width=source.width;tile.height=source.height
  if(source instanceof ImageBitmap)tile.getContext('bitmaprenderer').transferFromImageBitmap(source)
 }
 function finish(id){
  const job=pending.get(id)
  pending.delete(id)
  return job
 }
 // Fallback for older browsers: one tile per frame on the page itself.
 function runLocal(){
  running=false
  const [id]=pending.keys()
  if(!local?.ready||id===undefined)return
  const {tile,done,job}=finish(id),side=Math.round((job.size+1)*job.ratio)
  tile.width=tile.height=side
  local.drawTile(tile.getContext('2d',{alpha:false}),job)
  done?.(null,tile)
  nextLocal()
 }
 function nextLocal(){if(local?.ready&&!running&&pending.size){running=true;setTimeout(runLocal,16)}}
 function request(tile,{x,y,z},done){
  const id=++serial,job={id,x,y,z,size:256,ratio:ratio()}
  tile.request=id
  pending.set(id,{tile,done,job})
  if(worker)worker.postMessage(job);else nextLocal()
 }
 function drop(tile){
  if(pending.delete(tile.request))worker?.postMessage({cancel:tile.request})
 }
 const Layer=L.GridLayer.extend({
  options:{className:'baseTiles',minZoom:10,maxZoom:18,keepBuffer:1,updateWhenIdle:false,updateWhenZooming:false,updateInterval:120},
  getEvents(){
   // Keep the old tiles, scaled, until the new zoom level is ready.
   const events=L.GridLayer.prototype.getEvents.call(this)
   delete events.viewprereset
   return events
  },
  createTile(coords,done){
   const tile=document.createElement('canvas')
   request(tile,coords,done)
   return tile
  }
 })
 const layer=new Layer()
 layer.on('tileunload',e=>drop(e.tile))
 function repaint(){for(const {el,coords} of Object.values(layer._tiles)){
  const waiting=pending.get(el.request)
  if(!waiting)request(el,coords)
 }}
 async function startLocal(){
  if(local)return
  worker?.terminate();worker=null
  pending.clear()
  local=createBase()
  const main=await local.loadMain()
  local.ready=true
  if(layer._map)layer.redraw()
  const details=await local.loadDetails()
  repaint();onLoaded(main&&details)
 }
 try{
  if(typeof OffscreenCanvas==='undefined'||!new OffscreenCanvas(1,1).getContext('2d'))throw Error('unsupported')
  worker=new Worker(new URL('base-worker.js?v=26',import.meta.url),{type:'module'})
  worker.onerror=startLocal
  worker.onmessage=({data})=>{
   if(data.loaded){repaint();onLoaded(data.ok);return}
   const job=finish(data.id)
   if(!job){data.bitmap.close();return}
   put(job.tile,data.bitmap)
   job.done?.(null,job.tile)
  }
 }catch{startLocal()}
 return layer
}

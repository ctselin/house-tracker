import {createBase} from './basemap.js?v=26'
const base=createBase(),queue=new Map(),tick=new MessageChannel()
let ready=false,busy=false,latest=0
const wake=()=>{if(ready&&!busy&&queue.size){busy=true;tick.port2.postMessage(0)}}
// One tile per turn, so cancelled tiles and newer zoom levels are seen between tiles.
tick.port1.onmessage=()=>{
 busy=false
 let job
 for(const v of queue.values())if(v.z===latest){job=v;break}
 job??=queue.values().next().value
 if(!job)return
 queue.delete(job.id)
 const side=Math.round((job.size+1)*job.ratio),canvas=new OffscreenCanvas(side,side)
 base.drawTile(canvas.getContext('2d',{alpha:false,willReadFrequently:true}),job)
 const bitmap=canvas.transferToImageBitmap()
 postMessage({id:job.id,bitmap},[bitmap])
 wake()
}
onmessage=({data})=>{
 if(data.cancel)queue.delete(data.cancel)
 else{queue.set(data.id,data);latest=data.z;wake()}
}
const main=await base.loadMain()
ready=true;wake()
const details=await base.loadDetails()
postMessage({loaded:true,ok:main&&details})

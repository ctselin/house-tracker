// Draws the street basemap as square tiles. Shared by the background worker
// and, on browsers without OffscreenCanvas, by the page itself.
const fact=2**18
export const scale0=256*fact/360
export const world=(lng,lat)=>[(lng-121)*scale0,scale0*(25-Math.asinh(Math.tan(lat*Math.PI/180))*180/Math.PI)]
const names=['wood','field','built','park','bank','sea','River','water','lane','road','major','rail','freeway']
const detailNames=['wood','field','built','park','lane']
const offset=world(121,25)
// Projected position of 25N 121E as a fraction of the whole Mercator square.
const anchor=[(121+180)/360,.5-Math.asinh(Math.tan(25*Math.PI/180))/(2*Math.PI)]
const style={
 wood:['#c5dfc8'],field:['#dcead0'],park:['#b0dcb9'],built:['#dedfe5'],bank:['#efe6d0'],water:['#91c9e9'],sea:['#91c9e9'],
 River:[null,'#91c9e9',1.7],lane:[null,'#fff',1.35],road:[null,'#fff',2.7],major:[null,'#fff',4.7],rail:[null,'#c1c5ce',1.1],freeway:[null,'#fff5cf',3.8]
}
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
export function createBase(){
 const base=Object.fromEntries(names.map(k=>[k,[]]))
 async function loadPath(k){
  const response=await fetch(new URL('data/'+k+'.bin',import.meta.url))
  if(!response.ok)throw Error(k)
  base[k]=binPaths(await response.arrayBuffer())
 }
 // Retry only the unavailable file, keeping any layers already decoded.
 const loadAll=async list=>(await Promise.allSettled(list.map(k=>loadPath(k).catch(async()=>{
  await new Promise(resolve=>setTimeout(resolve,1500))
  await loadPath(k)
 })))).every(r=>r.status==='fulfilled')
 // Each tile is one pixel oversize so scaled neighbours never show a seam.
 function drawTile(b,{x,y,z,size,ratio}){
  const s=2**(z-18),full=256*2**z,edge=size+1
  const tx=anchor[0]*full-offset[0]*s-x*size,ty=anchor[1]*full-offset[1]*s-y*size
  b.setTransform(ratio,0,0,ratio,0,0)
  b.fillStyle='#e9e9e7';b.fillRect(0,0,edge,edge)
  b.setTransform(s*ratio,0,0,s*ratio,tx*ratio,ty*ratio);b.lineCap='round';b.lineJoin='round'
  const wide=Math.min(2.5,Math.max(.44,2**((z-12.65)*.39)))
  for(const kind of names){
   if(kind==='lane'&&z<11.3)continue
   const [fill,stroke,lw]=style[kind]
   const paths=base[kind].filter(({bounds:[a,d,g,f]})=>g*s+tx>=-8&&f*s+ty>=-8&&a*s+tx<edge+8&&d*s+ty<edge+8)
   if(fill){
    b.fillStyle=fill
    for(const part of paths)b.fill(part.path,'evenodd')
   }else{
    if(kind==='major'||kind==='freeway'||kind==='road'&&z>=14){
     b.strokeStyle=kind==='freeway'?'#d6caa6':'#ced2d2'
     b.lineWidth=(lw*wide+1.3)/s
     for(const part of paths)b.stroke(part.path)
    }
    b.strokeStyle=stroke;b.lineWidth=lw*wide/s
    for(const part of paths)b.stroke(part.path)
   }
  }
 }
 return {drawTile,loadMain:()=>loadAll(names.filter(k=>!detailNames.includes(k))),loadDetails:()=>loadAll(detailNames)}
}

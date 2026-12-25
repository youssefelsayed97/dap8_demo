// Reuse the bundled ZXing binary. The original handler is replaced below.
importScripts('./missing-reader-v6.js')
const corners=p=>p&&[p.topLeft,p.topRight,p.bottomRight,p.bottomLeft].every(q=>Number.isFinite(q?.x)&&Number.isFinite(q?.y))?[p.topLeft,p.topRight,p.bottomRight,p.bottomLeft]:null
const valid=c=>!c.error&&c.isValid!==false&&c.text?.trim()
const textOf=c=>c.text.trim().toUpperCase()
const hasAT=c=>valid(c)&&/AT[0-9]/.test(textOf(c))
const options={tryRotate:true,tryHarder:true,tryDownscale:true,tryInvert:true,maxNumberOfSymbols:12}
const square=['DataMatrix','QRCode']
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)

// Map a unit square to the candidate's quadrilateral, retaining a quiet margin.
function rectify(image,points){
 const [a,b,c,d]=points
 const lengths=points.map((p,i)=>distance(p,points[(i+1)%4]))
 if(Math.min(...lengths)<10||Math.max(...lengths)>5*Math.min(...lengths))return
 const x1=b.x-c.x,x2=d.x-c.x,y1=b.y-c.y,y2=d.y-c.y
 const dx=a.x-b.x+c.x-d.x,dy=a.y-b.y+c.y-d.y
 const det=x1*y2-x2*y1
 if(Math.abs(det)<20)return
 const g=(dx*y2-x2*dy)/det,h=(x1*dy-dx*y1)/det
 if(Math.min(1+g,1+h,1+g+h)<.08)return
 const size=Math.max(192,Math.min(576,Math.round(Math.max(...lengths)*2)))
 const out=new ImageData(size+48,size+48)
 out.data.fill(255)
 for(let y=0;y<size;y++){
  const v=(y+.5)/size
  for(let x=0;x<size;x++){
   const u=(x+.5)/size,w=1+g*u+h*v
   const sx=Math.round((a.x+(b.x*(1+g)-a.x)*u+(d.x*(1+h)-a.x)*v)/w)
   const sy=Math.round((a.y+(b.y*(1+g)-a.y)*u+(d.y*(1+h)-a.y)*v)/w)
   if(sx<0||sy<0||sx>=image.width||sy>=image.height)continue
   const i=(sy*image.width+sx)*4,j=((y+24)*out.width+x+24)*4
   out.data[j]=out.data[j+1]=out.data[j+2]=image.data[i+1]
  }
 }
 return out
}

// Score edge density in small tiles when no finder pattern was decoded.
function detailRegion({width:w,height:h,data}){
 const step=Math.max(32,Math.round(Math.min(w,h)/9))
 let best=0,bx,by
 for(let y=0;y<h-step;y+=step)for(let x=0;x<w-step;x+=step){
  let score=0
  for(let j=y;j<y+step;j+=3)for(let i=x;i<x+step;i+=3){
   const k=(j*w+i)*4+1
   if(Math.abs(data[k]-data[k+4])>38||Math.abs(data[k]-data[k+w*4])>38)score++
  }
  if(score>best){best=score;bx=x;by=y}
 }
 if(best<step*step*.008)return
 const side=Math.min(320,step*4,w,h)
 const x=Math.min(w-side,Math.max(0,bx-Math.floor((side-step)/2)))
 const y=Math.min(h-side,Math.max(0,by-Math.floor((side-step)/2)))
 return [{x,y},{x:x+side,y},{x:x+side,y:y+side},{x,y:y+side}]
}
let misses=0
self.onmessage=async({data:{image,bag}})=>{
 try{
  await ready
  const formats=bag?[...square,'Code128','Code39','ITF']:square
  const raw=await ZXingWASM.readBarcodes(image,{...options,formats,returnErrors:true})
  const hits=raw.filter(valid).map(c=>({text:textOf(c),points:corners(c.position)}))
  if(raw.some(hasAT))misses=0
  else if(++misses%2===0){
   const candidates=raw.filter(c=>!valid(c)).map(c=>corners(c.position)).filter(Boolean).slice(0,2)
   if(!candidates.length&&misses%4===0){
    const area=detailRegion(image)
    if(area)candidates.push(area)
   }
   for(const p of candidates){
    const crop=rectify(image,p)
    if(!crop)continue
    const extra=await ZXingWASM.readBarcodes(crop,{...options,formats:square})
    for(const c of extra.filter(hasAT)){
     const q=corners(c.position)
     const points=q&&p[0].y===p[1].y&&p[0].x===p[3].x?q.map(t=>({
      x:p[0].x+(t.x-24)*(p[1].x-p[0].x)/(crop.width-48),
      y:p[0].y+(t.y-24)*(p[3].y-p[0].y)/(crop.height-48)
     })):p
     hits.push({text:textOf(c),points})
    }
   }
  }
  for(const hit of hits)if(hit.points)hit.points=hit.points.map(p=>[p.x/image.width,p.y/image.height])
  self.postMessage({codes:hits.map(h=>h.text),hits})
 }catch(e){self.postMessage({error:String(e)})}
}

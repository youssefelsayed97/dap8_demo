importScripts('./missing-reader-v6.js?v=11')
self.onmessage=async({data:image})=>{
 try{
  await ready
  const hits=await ZXingWASM.readBarcodes(image,{...readOptions,formats:squareFormats,maxNumberOfSymbols:24})
  postMessage(hits.map(({text,position:p})=>({
   text:text.trim().toUpperCase(),
   points:[p.topLeft,p.topRight,p.bottomRight,p.bottomLeft].map(({x,y})=>[x/image.width,y/image.height])
  })))
 }catch{postMessage(null)}
}

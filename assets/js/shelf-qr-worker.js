// Reuse the same bundled ZXing-WASM engine as Missing Items Finder.
importScripts('../../missing-items/missing-reader-v6.js?v=11');
let missed=0;
function cropTile(image, step) {
  const size=Math.round(Math.min(image.width,image.height)*.72);
  if(size<32)return image;
  const [x,y]=[[0,0],[1,1],[1,0],[0,1],[.5,.5],[.5,0],[.5,1],[0,.5],[1,.5]][step%9];
  const sx=Math.round((image.width-size)*x),sy=Math.round((image.height-size)*y);
  const out=new ImageData(size,size);
  for(let row=0;row<size;row++){
    const offset=((sy+row)*image.width+sx)*4;
    out.data.set(image.data.subarray(offset,offset+size*4),row*size*4);
  }
  return out;
}
async function decodeShelf(image) {
  // Preserve the original value; the page performs the existing shelf lookup.
  const results=await ZXingWASM.readBarcodes(image,{...readOptions,formats:['QRCode']});
  return [...new Set(results.map(r=>r.text.trim()).filter(Boolean))];
}
self.onmessage=async({data})=>{
  try {
    await ready;
    const image=data.image;
    let codes=await decodeShelf(image);
    // Alternate edge/corner tiles with angle/contrast compensation after misses.
    if(!codes.length && image.width>=64 && image.height>=64 && missed++>0){
      const step=missed-2;
      const alternate=step%2===0?angledSample(image,Math.floor(step/2)%4):cropTile(image,Math.floor(step/2)%9);
      codes=await decodeShelf(alternate);
    }
    if(codes.length)missed=0;
    self.postMessage({codes});
  } catch(error) {
    self.postMessage({error:String(error)});
  }
};
ready.then(()=>self.postMessage({ready:true}),error=>self.postMessage({error:String(error)}));

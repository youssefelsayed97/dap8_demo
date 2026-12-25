const cameraTools=(()=>{
 const el=id=>document.getElementById(id)
 let activeReader=null,track,focus=false,flash=false,epoch=0,previous,skips=0,zoom=true,points,reading=false,aiming=false
 const box=el('labelBox'),view=el('lens'),dialog=el('readDialog')
 function paint(p){
  points=p
  let scale=1,tx=0,ty=0
  box.style.visibility=p?'visible':'hidden'
  if(p){
   const xs=p.map(q=>q[0]),ys=p.map(q=>q[1])
   const width=Math.max(...xs)-Math.min(...xs),height=Math.max(...ys)-Math.min(...ys)
   const cx=Math.min(...xs)+width/2,cy=Math.min(...ys)+height/2
   if(zoom&&Math.max(width,height)<.24){
    scale=Math.min(2.4,.32/Math.max(.001,width,height))
    const offset=c=>Math.max(1-scale,Math.min(0,.5-scale*c))
    tx=offset(cx);ty=offset(cy)
   }
   box.setAttribute('points',p.map(([x,y])=>[100*(x*scale+tx),100*(y*scale+ty)].join(',')).join(' '))
  }
  el('vid').style.transform='translate('+100*tx+'%,'+100*ty+'%) scale('+scale+')'
  el('zoom').textContent=zoom?(scale>1?scale.toFixed(1)+'×':'Auto zoom'):'Zoom off'
  el('zoom').setAttribute('aria-pressed',String(zoom))
 }
 el('zoom').onclick=()=>{zoom=!zoom;paint(points)}
 function showTorch(){
  el('torch').textContent=flash?'Light on':'Light off'
  el('torch').setAttribute('aria-pressed',String(flash))
 }
 async function start(t){
  track=t;const id=++epoch
  let caps={}
  try{caps=t.getCapabilities?.()||{}}catch{}
  focus=!!caps.focusMode?.includes('continuous')
  flash=!!t.getSettings?.().torch
  el('torch').hidden=!caps.torch
  el('torch').disabled=false
  showTorch();paint(null);el('tools').hidden=false
  if(focus)try{await t.applyConstraints({advanced:[{focusMode:'continuous'}]})}catch{if(id===epoch)focus=false}
 }
 el('torch').onclick=async()=>{
  if(!track)return
  const t=track,want=!flash
  el('torch').disabled=true
  try{
   await t.applyConstraints({advanced:[{...(focus?{focusMode:'continuous'}:{}),torch:want}]})
   if(t!==track)return
   flash=t.getSettings?.().torch??want;showTorch()
   if(flash!==want)throw Error()
  }catch{if(t===track)message('Light unavailable. Try brighter surroundings.')}
  finally{if(t===track)el('torch').disabled=false}
 }
 // Skip at most two frames during motion if strong fine edges are also absent.
 function blurred(image){
  const {width:w,height:h,data}=image
  const sample=new Uint8Array(48*36)
  let changed=0,sharp=0,soft=0,i=0
  if(w<64||h<48)return false
  for(let y=0;y<36;y++)for(let x=0;x<48;x++){
   const k=4*(Math.floor(y*(h-5)/36)*w+Math.floor(x*(w-5)/48))+1
   const v=sample[i]=data[k]
   if(previous&&Math.abs(v-previous[i])>22)changed++
   if(Math.max(Math.abs(v-data[k+4]),Math.abs(v-data[k+4*w]))>32)sharp++
   if(Math.max(Math.abs(v-data[k+16]),Math.abs(v-data[k+16*w]))>36)soft++
   i++
  }
  previous=sample
  if(changed>80&&soft>18&&sharp<soft*.2&&skips<2){skips++;return true}
  skips=0;return false
 }
 function aim(on){
  aiming=on;paint(null)
  el('guide').hidden=!on;el('cancelAim').hidden=!on
  el('zoom').hidden=on
  el('readAT').textContent=on?'Capture AT':'Read AT'
  if(on){clearRed();held='';el('live').textContent='Fit one printed AT number inside the frame'}
  else if(track)el('live').textContent='Scanning · QR and Data Matrix'
 }
 function cancel(){
  epoch++;reading=false
  activeReader?.terminate();activeReader=null
  if(dialog.open)dialog.close()
  el('capture').width=1;el('manualAT').value=''
  aim(false);if(track)resumeCamera()
 }
 function stop(){
  track=null;previous=null;skips=0;cancel()
  el('tools').hidden=true
 }
 el('cancelAim').onclick=cancel
 el('cancelRead').onclick=cancel
 dialog.oncancel=e=>{e.preventDefault();cancel()}
 el('confirmRead').onsubmit=e=>{
  e.preventDefault()
  const id=el('manualAT').value.toUpperCase().replace(/\s/g,'')
  if(!/^AT[0-9]+$/.test(id)){el('readStatus').textContent='Enter AT followed by all digits.';return}
  cancel();held=id;misses=0;scan(id,true)
 }
 el('readAT').onclick=async()=>{
  if(!track||checking||el('hit').open||reading)return
  if(!aiming){aim(true);return}
  const [ox,oy,w,h]=visibleFrame()
  if(!w||!h||video.readyState<2)return
  const canvas=el('capture'),guide=el('guide')
  const sx=ox+w*guide.offsetLeft/view.clientWidth,sy=oy+h*guide.offsetTop/view.clientHeight
  const sw=w*guide.offsetWidth/view.clientWidth,sh=h*guide.offsetHeight/view.clientHeight
  canvas.width=1000;canvas.height=Math.round(1000*sh/sw)
  const ctx=canvas.getContext('2d')
  ctx.filter='grayscale(1) contrast(135%)'
  ctx.drawImage(video,sx,sy,sw,sh,0,0,canvas.width,canvas.height)
  reading=true;const id=++epoch
  const input=el('manualAT'),status=el('readStatus')
  input.value='';status.textContent='Reading… You can also type the number.'
  dialog.showModal()
  let worker,timeout
  try{
   const recognize=async()=>{
    const lib=await library('Tesseract','https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js')
    if(id!==epoch)return
    worker=await lib.createWorker('eng')
    if(id!==epoch){worker.terminate();return}
    activeReader=worker
    await worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'AT0123456789'})
    if(id!==epoch)return
    return (await worker.recognize(canvas)).data.text
   }
   const raw=await Promise.race([recognize(),new Promise((_,fail)=>timeout=setTimeout(fail,20000))])
   if(id!==epoch)return
   const code=raw.toUpperCase().replace(/\s/g,'')
   if(!/^AT[0-9]+$/.test(code))throw Error()
   if(!input.value)input.value=code
   status.textContent='Check every digit against the label before searching.'
  }catch{if(id===epoch){epoch++;status.textContent='Could not read one AT number. Enter it below or retake.'}}
  finally{clearTimeout(timeout);if(worker&&activeReader===worker){activeReader=null;worker.terminate()}}
 }
 return {start,stop,blurred,paint,get paused(){return aiming||reading}}
})()

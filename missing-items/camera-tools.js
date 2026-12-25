const cameraTools=(()=>{
 const el=id=>document.getElementById(id)
 let activeReader=null,track,focus=false,flash=false,epoch=0,reading=false,aiming=false
 const view=el('lens'),dialog=el('readDialog')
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
  showTorch();el('tools').hidden=false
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
 function aim(on){
  aiming=on
  el('guide').hidden=!on;el('cancelAim').hidden=!on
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
  track=null;cancel()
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
 return {start,stop,get paused(){return aiming||reading}}
})()

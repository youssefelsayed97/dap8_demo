'use strict'
const $=id=>document.getElementById(id)
let audio
function audioProblem(){
 console.warn('Scan audio unavailable')
}
function sound(){
 try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{}
 try{
  if(!audio||audio.state==='closed')audio=new (window.AudioContext||window.webkitAudioContext)()
  if(audio.state!=='running')audio.resume().catch(audioProblem)
  return audio
 }catch{audioProblem()}
}
function unlockSound(){
 const ctx=sound()
 if(!ctx)return
 try{
  const src=ctx.createBufferSource()
  src.buffer=ctx.createBuffer(1,1,ctx.sampleRate)
  src.connect(ctx.destination);src.start()
 }catch{audioProblem()}
}
function rackAcceptedTone(){
 const ctx=sound()
 if(!ctx)return
 try{
  const t=ctx.currentTime,osc=ctx.createOscillator(),volume=ctx.createGain(),gain=volume.gain
  osc.type='triangle'
  osc.frequency.setValueAtTime(640,t)
  osc.frequency.linearRampToValueAtTime(960,t+.16)
  gain.setValueAtTime(0,t)
  gain.linearRampToValueAtTime(.42,t+.012)
  gain.setValueAtTime(.42,t+.28)
  gain.exponentialRampToValueAtTime(.001,t+.46)
  osc.connect(volume);volume.connect(ctx.destination)
  osc.onended=()=>{osc.disconnect();volume.disconnect()}
  osc.start(t);osc.stop(t+.47)
 }catch{audioProblem()}
}
const rejectPulseMs=65, rejectGapMs=40
const rejectBeat=(rejectPulseMs+rejectGapMs)/1000
function alertTone(found){
 const ctx=sound()
 try{
  navigator.vibrate?.(found ? 180 : [rejectPulseMs,rejectGapMs,rejectPulseMs])
 }catch{}
 if(!ctx)return
 try{
  const t=ctx.currentTime,osc=ctx.createOscillator(),volume=ctx.createGain(),gain=volume.gain
  osc.type=found?'sine':'triangle'
  osc.frequency.setValueAtTime(found?880:420,t)
  osc.frequency.setValueAtTime(found?1250:260,t+(found ? 0.14:rejectBeat))
  gain.setValueAtTime(0,t)
  for(const start of found?[t]:[t,t+rejectBeat]){
   gain.linearRampToValueAtTime(found ? 0.22:.30,start+.006)
   gain.setValueAtTime(found ? 0.22:.30,start+(found ? 0.31:rejectPulseMs/1000))
   gain.linearRampToValueAtTime(0,start+(found ? 0.34:.09))
  }
  osc.connect(volume);volume.connect(ctx.destination)
  osc.onended=()=>{osc.disconnect();volume.disconnect()}
  osc.start(t);osc.stop(t+(found ? 0.34:.2))
 }catch{audioProblem()}
}

const video=$('video'),boxes=$('boxes'),pen=boxes.getContext('2d')
const capture=document.createElement('canvas'),source=capture.getContext('2d',{willReadFrequently:true})
const seen=new Map(),confirmed=new Set(),rackPattern=/^[A-Z]\d{1,3}-[1-4]?[A-Z]$/
let missing=new Set($('list').value.split(/\s+/)),active='',worker,stream,timer,timeout,epoch=0,frame=[],lastRack='',started=false
const statusLine=text=>$('status').textContent=text
const state=id=>confirmed.has(id)?'yellow':missing.has(id)?'green':'red'
const colors={green:'#00ed89',red:'#ff304c',yellow:'#ffd329',blue:'#4dbaff'}
function draw(){
 const bounds=boxes.getBoundingClientRect()
 const w=Math.round(bounds.width*devicePixelRatio),h=Math.round(bounds.height*devicePixelRatio)
 if(boxes.width!==w||boxes.height!==h){boxes.width=w;boxes.height=h}
 pen.clearRect(0,0,w,h)
 for(const {points,id,rack} of frame){
  const color=colors[rack?'blue':state(id)]
  pen.beginPath()
  points.forEach(([x,y],i)=>i?pen.lineTo(x*w,y*h):pen.moveTo(x*w,y*h))
  pen.closePath();pen.lineJoin='round'
  pen.fillStyle=color+'22';pen.fill()
  pen.lineWidth=6*devicePixelRatio;pen.strokeStyle='#061d3388';pen.stroke()
  pen.lineWidth=3.5*devicePixelRatio;pen.strokeStyle=color;pen.stroke()
  if(id&&state(id)!=='red'){
   const label=id.slice(-4),scale=devicePixelRatio
   const x=Math.max(0,Math.min(w-46*scale,points[0][0]*w)),y=Math.max(0,Math.min(...points.map(p=>p[1]))*h-20*scale)
   pen.fillStyle=color;pen.fillRect(x,y,46*scale,19*scale)
   pen.fillStyle='#061d33';pen.font='bold '+13*scale+'px monospace';pen.fillText(label,x+6*scale,y+14*scale)
  }
 }
}
function refresh(){
 $('active').textContent=active||'No rack'
 $('end').hidden=!active
 $('total').textContent=(seen.get(active)?.size||0)+' in bag · '+new Set([...seen.values()].flatMap(set=>[...set])).size+' unique'
 $('pending').replaceChildren();$('log').replaceChildren()
 const pending=new Set()
 let count=0
 for(const [rack,ids] of seen)for(const id of ids){
  const row=document.createElement('div')
  row.className=state(id)
  row.textContent=rack+' · '+id+' · '+({green:'Missing',red:'Not listed',yellow:'Already found'})[state(id)]
  $('log').prepend(row);count++
  if(state(id)!=='green'||pending.has(id))continue
  pending.add(id)
  const line=document.createElement('div'),button=document.createElement('button')
  line.className='row green';button.textContent='Confirm found'
  line.append(rack+' · '+id,button);$('pending').append(line)
  button.onclick=()=>{confirmed.add(id);refresh();draw();statusLine(id+' · Found confirmed')}
 }
 $('historyTitle').textContent='Scan history · '+count
 $('listTitle').textContent='Test missing list · '+missing.size+' IDs'
}
function openRack(id){
 if(!rackPattern.test(id))return statusLine('Enter a rack such as A17-4A.')
 if(active===id)return
 active=id
 if(!seen.has(id))seen.set(id,new Set())
 $('rackInput').value='';rackAcceptedTone();refresh();statusLine(id+' · Ready for packages')
}
function processFrame(hits){
 const locations=new Set(),packages=new Set()
 frame=[]
 for(const hit of hits){
  if(rackPattern.test(hit.text)){locations.add(hit.text);frame.push({...hit,rack:true});continue}
  const ids=[...new Set(hit.text.match(/AT\d+/g)||[])]
  if(ids.length===1){packages.add(ids[0]);frame.push({...hit,id:ids[0]})}
 }
 const rack=[...locations][0]
 if(!rack)lastRack=''
 if(locations.size>1||(rack&&active&&rack!==active&&packages.size)){
  frame=[];draw();statusLine('Show just one rack before switching bags.');return
 }
 if(rack&&rack!==lastRack){lastRack=rack;openRack(rack)}
 if(!active){frame=frame.filter(h=>h.rack);draw();statusLine('Scan a rack first');return}
 const bag=seen.get(active),added=[...packages].filter(id=>!bag.has(id))
 added.forEach(id=>bag.add(id))
 if(added.length){
  const found=added.some(id=>state(id)==='green')
  if(found||added.some(id=>state(id)==='red'))alertTone(found)
  if(found)try{
   const speech=new SpeechSynthesisUtterance('Missing item found.');speech.lang='en-US'
   speechSynthesis.cancel();speechSynthesis.speak(speech)
  }catch{}
  refresh()
 }
 draw()
 const matches=[...packages].filter(id=>state(id)==='green').length
 statusLine(packages.size?packages.size+' visible · '+matches+' missing · '+bag.size+' scanned in '+active:active+' · Ready for packages')
}
function stop(reason){
 epoch++;started=false;clearTimeout(timer);clearTimeout(timeout)
 worker?.terminate();worker=null;stream?.getTracks().forEach(t=>t.stop());stream=null
 video.srcObject=null;frame=[];draw();lastRack=''
 $('prompt').hidden=false;$('camera').textContent='Open camera';statusLine(reason)
}
function tick(n){
 if(epoch!==n)return
 if(video.readyState<2||document.hidden){timer=setTimeout(()=>tick(n),120);return}
 const w=video.videoWidth,h=video.videoHeight,ratio=video.clientWidth/video.clientHeight
 const sw=Math.min(w,h*ratio),sh=Math.min(h,w/ratio),scale=Math.min(1,1440/Math.max(sw,sh))
 const cw=Math.round(sw*scale),ch=Math.round(sh*scale)
 if(capture.width!==cw||capture.height!==ch){capture.width=cw;capture.height=ch}
 source.drawImage(video,(w-sw)/2,(h-sh)/2,sw,sh,0,0,cw,ch)
 const img=source.getImageData(0,0,cw,ch),atRack=active
 worker.onmessage=({data})=>{
  if(epoch!==n)return
  clearTimeout(timeout)
  if(!data)return stop('Reader failed. Reopen the camera.')
  if(active===atRack&&!document.hidden)processFrame(data)
  timer=setTimeout(()=>tick(n),30)
 }
 timeout=setTimeout(()=>stop('Reader timed out. Reopen the camera.'),8000)
 worker.postMessage(img,[img.data.buffer])
}
$('camera').onclick=async()=>{
 if(started)return stop('Camera stopped')
 unlockSound();started=true
 const n=++epoch
 $('camera').textContent='Stop camera';statusLine('Starting camera…')
 try{
  const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1600},height:{ideal:1200}},audio:false})
  if(n!==epoch){media.getTracks().forEach(t=>t.stop());return}
  stream=media;video.srcObject=media;await video.play()
  if(n!==epoch)return
  $('prompt').hidden=true
  worker=new Worker('./multi-reader.js?v=1')
  worker.onerror=()=>{if(n===epoch)stop('Multi-scan unavailable. Try a current browser.')}
  tick(n)
 }catch{if(n===epoch)stop('Camera unavailable. Check permission and try again.')}
}
$('rackForm').onsubmit=e=>{e.preventDefault();unlockSound();openRack($('rackInput').value.trim().toUpperCase());frame=[];draw()}
$('end').onclick=()=>{active='';stop('Bag closed · Open a new rack');refresh()}
$('apply').onclick=()=>{
 const ids=$('list').value.trim().toUpperCase().split(/[\s,;]+/)
 if(ids.some(id=>!/^AT\d+$/.test(id))){$('feedback').textContent='Enter complete AT numbers.';return}
 missing=new Set(ids);confirmed.forEach(id=>{if(!missing.has(id))confirmed.delete(id)})
 $('feedback').textContent='Updated for this tab.';refresh();draw()
}
window.addEventListener('pagehide',()=>stop('Camera stopped'))
refresh()

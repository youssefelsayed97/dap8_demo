const $=id=>document.getElementById(id)
const empty=()=>({active:null,scanned:new Set()})
let d=empty(),finger=false,reader,session=0,pending='',audio
const endpoint='https://umsfagilzqldwlzczswz.supabase.co',publicKey='sb_publishable_mYh67QTWUkeQyI2wmpKqRA_mYhBtqFW'
let ids=[],counts={batch:0,revision:-1,total:0,found:0},online=false,checking=false,saving=false,adminKey='',editRevision=-1
async function api(op,args={}){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000)
 try{
 const res=await fetch(endpoint+'/rest/v1/rpc/mif_api',{method:'POST',headers:{apikey:publicKey,'Content-Type':'application/json'},body:JSON.stringify({op,...args}),signal:controller.signal,cache:'no-store'})
 const data=await res.json()
 if(!res.ok)throw Error(data.message||'Sync error')
 return data
 }finally{clearTimeout(timer)}
}
function updateCounts(row){
 if(row.revision<counts.revision||row.shift_id<shift){if(row.racks)refreshPending=true;return}
 const changed=counts.revision!==row.revision||!online
 const replaced=row.batch!==counts.batch
 counts={total:row.total,found:row.found,batch:row.batch,revision:row.revision};online=true
 if(replaced){
  clearRed();held='';pending='';$('hit').close();$('stage').classList.remove('matched')
  $('code').value=''
  if(!row.total)stop()
  message(row.total?'New list ready. Rack history kept.':'Waiting for supervisor to publish a list.')
 }
 if(row.racks)adoptBoard(row)
 else if(row.rack_version>rackVersion||changed)queueMicrotask(sync)
 if(row.racks&&!changed){render();if(unlocked)preview()}
 if(changed){render();if(unlocked)preview();trackingViews.forEach(refresh=>refresh())}
}
let syncing=null
function sync(){
 if(syncing){refreshPending=true;return syncing}
 syncing=(async()=>{
  do{
   refreshPending=false
   try{updateCounts(await rackRequest('rack_board'))}
   catch{online=false;render();break}
  }while(refreshPending)
 })().finally(()=>{syncing=null})
 return syncing
}
let socket,heartbeat,subscribed=false,lastSync=0
function subscribe(){
 if(socket||document.hidden)return
 try{
 const ws=socket=new WebSocket(endpoint.replace('https:','wss:')+'/realtime/v1/websocket?apikey='+encodeURIComponent(publicKey)+'&vsn=1.0.0')
 let ref=0
 const send=(topic,event,payload)=>ws.send(JSON.stringify({topic,event,payload,ref:String(++ref)}))
 ws.onopen=()=>{
  send('realtime:mif_counts','phx_join',{config:{broadcast:{self:false},presence:{key:''},postgres_changes:[{event:'UPDATE',schema:'public',table:'mif_counts'}]}})
  heartbeat=setInterval(()=>{if(ws.readyState===1)send('phoenix','heartbeat',{})},25000)
 }
 ws.onmessage=e=>{
  const m=JSON.parse(e.data)
  if(m.event==='phx_reply'&&m.ref==='1'){subscribed=m.payload.status==='ok';sync()}
  if(m.event==='postgres_changes')sync()
  if(m.event==='system'&&m.payload.status==='error')subscribed=false
 }
 ws.onclose=()=>{clearInterval(heartbeat);subscribed=false;socket=null}
 }catch{socket=null}
}
function connect(){if(!document.hidden){subscribe();sync()}}
async function lookupToken(id){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id))
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}

// A per-tab key lets a refresh resume a rack without identifying an employee.
const operator=(()=>{
 const key='mif.tabKey'
 let value
 try{value=sessionStorage.getItem(key)}catch{}
 if(!/^[a-f0-9]{32}$/.test(value)){
  value=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
  try{sessionStorage.setItem(key,value)}catch{}
 }
 return value
})()
let blocked=false,shift=0,rackVersion=-1,racks=[],previous=[],refreshPending=false
const rackCodes=new Map()
function rackName(value){
 const raw=String(value).trim().toUpperCase()
 const name=raw.replace(/^([A-Z]\d{1,3})[.\s-]([1-4])\s*([A-Z])$/,'$1-$2$3')
 return rackCodes.get(raw)||(/^[A-Z]\d{1,3}-[1-4]?[A-Z]$/.test(name)?name:'')
}
const shelvesReady=(async()=>{
 try{
  const res=await fetch('https://workshopbox.github.io/stem2.0/locations_data.js',{signal:AbortSignal.timeout(9000)})
  if(!res.ok)throw Error()
  const src=await res.text()
  const map=JSON.parse(src.slice(src.indexOf('{'),src.lastIndexOf('}')+1))
  for(const [name,uuid] of Object.entries(map)){
   if(/^[A-Z]\d{1,3}-[1-4]?[A-Z]$/.test(name))rackCodes.set(String(uuid).toUpperCase(),name)
  }
  if(!rackCodes.size)throw Error()
 }catch{$('mapNote').hidden=false}
})()
const current=()=>racks.find(r=>r.id===d.active&&r.mine)
const rackRequest=(op,target,token)=>api(op,{codes:target?[operator,target]:[operator],expected:shift,token})
function message(t,good=false){$('msg').textContent=t;$('msg').className=good?'good':''}
function rackLine(name,state,detail){
 const row=document.createElement('div'),label=document.createElement('div'),title=document.createElement('b'),info=document.createElement('small'),badge=document.createElement('span')
 row.className='rackLine';title.textContent=name;info.textContent=detail
 label.append(title,info);badge.textContent=state
 badge.className='rackBadge '+(state==='Searched'?'done':state==='In Progress'?'working':'')
 row.append(label,badge);return row
}
function drawBoard(){
 const filter=$('rackFilter').value.toUpperCase().trim().replace('.','-')
 const rows=racks.filter(r=>r.id.includes(filter))
 const board=$('history')
 const elements=rows.map(r=>rackLine(r.id,r.state,(r.mine?'This device · ':'')+r.total+' scanned'))
 if(!elements.length){
  const id=rackName(filter)
  if(id&&online)elements.push(rackLine(id,'Not Searched','No shared scans'))
  else elements.push(document.createTextNode(filter?'No matching racks.':'No racks opened this shift.'))
 }
 board.replaceChildren(...elements)
 $('rackSummary').textContent=racks.filter(r=>r.state==='Searched').length+' searched · '+racks.filter(r=>r.state==='In Progress').length+' in progress'
 $('shiftNo').textContent='Shift '+shift
}
$('rackFilter').oninput=drawBoard
function drawPrevious(){
 const zone=$('previous')
 zone.hidden=!previous.length
 $('previousRows').replaceChildren(...previous.map(m=>{
  const time=new Date(m.time).toLocaleString('en-GB',{timeZone:'Europe/Vienna',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})
  return rackLine('AT••••'+m.suffix+' · '+m.rack,racks.find(r=>r.id===m.rack)?.state||'Not Searched','Last scan · '+time)
 }))
}
function adoptBoard(row){
 if(row.shift_id<shift||row.rack_version<rackVersion||row.revision<counts.revision){refreshPending=true;return}
 const changedShift=shift&&shift!==row.shift_id
 const old=d.active
 shift=row.shift_id;rackVersion=row.rack_version;racks=row.racks;previous=row.previous
 d.active=racks.find(r=>r.mine)?.id||null
 if(changedShift){
  clearShiftDraft();d=empty();stop();pending='';$('hit').close();$('stage').classList.remove('matched')
  message('New shift started. Waiting for the new list.')
 }else if(old&&!d.active&&!checking)message('Rack released. Scan it again to continue.')
 if(old!==d.active){held='';misses=0;blocked=false}
 drawBoard();drawPrevious()
}
function render(){
 $('note').textContent='Shared rack history · Package total is for this tab. End your search before leaving.'
 $('connection').textContent=!online?(counts.revision<0?'Connecting to the shared list…':'Disconnected · Showing last known counts'):(counts.total?(counts.total-counts.found)+' missing · '+counts.found+' found':'0 missing · Waiting for supervisor')
 for(const k of ['start','code','hid'])$(k).disabled=!counts.total||!shift
 $('entry').querySelector('button').disabled=!counts.total||!shift
 const b=current(),f=counts.found
 $('stats').innerHTML=['Total IDs','Found','Remaining','My Packages','Racks Searched'].map((l,i)=>'<div><small>'+l+'</small><b>'+[counts.total,f,counts.total-f,d.scanned.size,racks.filter(r=>r.state==='Searched').length][i]+'</b></div>').join('')
 $('title').textContent=b?'Scan Packages':'Scan Rack'
 $('state').textContent=!counts.total?'Waiting':b?'In Progress':'Ready';$('state').className=b?'tag':'tag ok'
 $('bag').textContent=b?b.id+' · '+b.total+' scanned · Scan the next rack to finish this one.':'Scan the shelf QR or type a location such as A17-1C.'
 $('actions').hidden=!b
 $('code').placeholder=b?'AT number or next rack':'Rack location or QR'
}
async function changeRack(target){
 if(checking||saving||!shift||$('hit').open)return
 if(target&&target===d.active&&current()){blocked=false;return message(target+' · Continue scanning packages.')}
 const old=d.active
 if(!target&&!old)return
 checking=true;$('finish').disabled=true
 const id=target||old
 try{
  const r=await rackRequest(target?'rack_open':'rack_end',id)
  rackVersion=Math.max(rackVersion,r.rack_version)
  const prior=r.prior?r.prior+' · '+(r.completed?'Searched':'Not Searched'):''
  if(r.shift_id!==shift)return
  blocked=false;d.active=target||null
  clearRed()
  if(!target){stop();held=''}
  const note=[prior,target?target+' · In Progress':''].filter(Boolean).join(' → ')
  message(note,true)
  if(stream)$('live').textContent=target+' · Scan packages'
  await sync()
 }catch(e){
  held=''
  blocked=true
  const reason=['Already searched','In progress on another device','Shift changed','Scan rack again'].includes(e.message)?e.message:'Could not verify rack. Check connection.'
  message(id+' · '+reason+(old&&target?' · Check the active rack before scanning.':''))
  if(stream)$('live').textContent=reason
  await sync()
 }finally{checking=false;$('finish').disabled=false;if(finger)$('code').focus()}
}
$('finish').onclick=()=>changeRack(null)
let soundOn=true,watchAudio
try{soundOn=localStorage.getItem('mif.sound')!=='off'}catch{}
function renderSound(){
 $('soundToggle').textContent=soundOn?'Sound on':'Sound off'
 $('soundToggle').setAttribute('aria-pressed',String(soundOn))
 $('soundTest').disabled=!soundOn
}
function audioProblem(){
 if(soundOn)$('soundNote').textContent='Audio paused. Tap Test sound and check media volume.'
}
function sound(){
 if(!soundOn)return
 try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{}
 try{
  if(!audio||audio.state==='closed'){
   audio=new (window.AudioContext||window.webkitAudioContext)()
   audio.onstatechange=()=>{if(audio?.state==='running')$('soundNote').textContent=''}
  }
  if(audio.state!=='running'){
   audio.resume().catch(audioProblem)
   clearTimeout(watchAudio)
   watchAudio=setTimeout(()=>{if(audio?.state!=='running')audioProblem()},800)
  }else $('soundNote').textContent=''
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
function alertTone(found){
 const ctx=sound()
 if(!ctx)return
 try{
  const t=ctx.currentTime,osc=ctx.createOscillator(),volume=ctx.createGain(),gain=volume.gain
  osc.type=found?'sine':'triangle'
  osc.frequency.setValueAtTime(found?880:420,t)
  osc.frequency.setValueAtTime(found?1250:260,t+(found ? 0.14:.105))
  gain.setValueAtTime(0,t)
  for(const start of found?[t]:[t,t+.105]){
   gain.linearRampToValueAtTime(found ? 0.22:.30,start+.006)
   gain.setValueAtTime(found ? 0.22:.30,start+(found ? 0.31:.065))
   gain.linearRampToValueAtTime(0,start+(found ? 0.34:.09))
  }
  osc.connect(volume);volume.connect(ctx.destination)
  osc.onended=()=>{osc.disconnect();volume.disconnect()}
  osc.start(t);osc.stop(t+(found ? 0.34:.2))
 }catch{audioProblem()}
}
$('soundToggle').onclick=()=>{
 soundOn=!soundOn
 try{localStorage.setItem('mif.sound',soundOn?'on':'off')}catch{}
 renderSound()
 $('soundNote').textContent=''
 if(soundOn)alertTone(true)
 else{
  clearTimeout(watchAudio)
  window.speechSynthesis?.cancel()
  if(audio){audio.onstatechange=null;audio.close().catch(()=>{});audio=null}
  try{if(navigator.audioSession)navigator.audioSession.type='auto'}catch{}
 }
 if(finger)$('code').focus()
}
$('soundTest').onclick=()=>{alertTone(true);if(finger)$('code').focus()}
renderSound()
let redTimer,cameraRed=false
function clearRed(){
 clearTimeout(redTimer)
 redTimer=null
 cameraRed=false
 $('stage').classList.remove('miss')
 $('msg').classList.remove('miss')
}
function noMatch(id,fromCamera){
 alertTone(false)
 message('Not on missing list · '+id)
 $('msg').className='miss'
 $('stage').classList.add('miss')
 if(fromCamera){cameraRed=true;return}
 redTimer=setTimeout(()=>{
  clearRed()
  if(stream)$('live').textContent='Scanning · Ready for next package'
 },1400)
}
function announceMatch(){
 $('stage').classList.add('matched')
 try{
  navigator.vibrate?.(180)
 }catch{}
 if(!soundOn)return
 alertTone(true)
 try{
  const voice=window.speechSynthesis
  if(!voice || !window.SpeechSynthesisUtterance)return
  voice.cancel()
  const alert=new window.SpeechSynthesisUtterance('Missing item found.')
  alert.lang='en-US'
  alert.rate=.95
  voice.speak(alert)
 }catch{}
}
function trackingIDs(value){
 return value.toUpperCase().match(/AT[0-9]+/g)||[]
}
function fitTracking(){
 const number=$('live').querySelector('.tracking')
 if(!number||!number.clientWidth)return
 number.style.fontSize='27px'
 if(number.scrollWidth>number.clientWidth){
  number.style.fontSize=Math.max(14,Math.floor(27*(number.clientWidth-2)/number.scrollWidth))+'px'
  if(number.scrollWidth>number.clientWidth){
   number.style.whiteSpace='normal';number.style.overflowWrap='anywhere';number.style.maxHeight='33px';number.style.overflowY='auto'
  }
 }
}
if(window.ResizeObserver)new ResizeObserver(fitTracking).observe($('live'))
function showTracking(id,state){
 const bar=$('live')
 if(bar.hidden)return
 const number=document.createElement('span'),status=document.createElement('span')
 number.className='tracking';number.textContent=id
 status.className='outcome '+state
 status.textContent={known:'Already Found',found:'Missing Item Found',absent:'Not on Missing List',waiting:'Still Missing'}[state]
 bar.replaceChildren(number,status)
 fitTracking()
}
async function scan(raw,fromCamera=false){
if(checking)return message('Checking another package. Scan again in a moment.')
if($('hit').open)return
if(!counts.total)return message('Waiting for supervisor to publish a list.')
clearRed()
let id=raw.trim().toUpperCase(),b=current();$('code').value=''
if(finger)$('code').focus()
const matches=trackingIDs(id)
if(!matches.length){
 if(/^[A-F0-9-]{36}$/.test(id))await shelvesReady
 const rack=rackName(id)
 if(!rack)return message('Unknown code. Scan the shelf QR or enter the rack location.')
 return changeRack(rack)
}
if(matches.length!==1)return message('Show one tracking code at a time.')
if(!b||blocked){
 if(stream)$('live').textContent='Scan the rack first'
 return message('Scan the rack first so this package has a location.')
}
id=matches[0]
checking=true
$('finish').disabled=true
const originalShift=shift
let digest
const before=counts.batch
let status
try{
 message('Checking '+id+'…')
 digest=await lookupToken(id)
 status=await rackRequest('rack_scan',b.id,digest)
 if(originalShift!==shift)return
 d.scanned.add(digest)
 if(current()?.id===b.id)current().total=status.rack_total
 updateCounts(status)
 if(before!==counts.batch||d.active!==(b?.id||null)||status.batch!==counts.batch||status.revision<counts.revision){held='';return message('List changed. Please rescan.')}
 }catch(e){held='';sync();return message(e.message==='Scan rack again'||e.message==='Shift changed'?'Scan rack again before continuing.':'No result. Check connection and rescan.')}
finally{checking=false;$('finish').disabled=false;render()}
showTracking(id,status.confirmed?'known':status.matches?'found':'absent')
if(status.confirmed)return message('Already Found · '+id)
if(status.matches){
message('Missing Item Found · '+id,true);pending=id;$('info').textContent=id+' · Rack '+b.id;$('hit').showModal();announceMatch()
}else noMatch(id,fromCamera)
}
async function resolve(ok){
 if(saving||!pending)return
 const id=pending
 if(ok){
  saving=true;$('yes').disabled=$('no').disabled=true
  try{
   const status=await api('confirm',{token:id,expected:counts.batch})
   updateCounts(status)
   if(pending!==id)return
  }catch{if(pending===id)$('info').textContent=id+' · Confirmation failed. Retry or close and rescan.';sync();return}
  finally{saving=false;$('yes').disabled=$('no').disabled=false}
 }
 $('hit').close();$('stage').classList.remove('matched');message((ok?'Found · ':'Still Missing · ')+id,ok)
 showTracking(id,ok?'known':'waiting');pending='';render();resumeCamera();if(finger)$('code').focus()
}
$('yes').onclick=()=>resolve(true);$('no').onclick=()=>resolve(false);$('hit').oncancel=e=>{e.preventDefault();resolve(false)}
$('entry').onsubmit=e=>{e.preventDefault();if(audio?.state!=='running')unlockSound();scan($('code').value)}
$('code').onkeydown=e=>{if(e.key==='Tab'&&finger&&e.target.value){e.preventDefault();scan(e.target.value)}}
let loop,stream,held='',misses=0,missingSince=0
let retryAt=0,stalledSince=0,lastVideoTime=-1,restarts=0
function stop(keepPreview=false){cameraTools.stop();wideDisabled=false;releaseWide();clearRed();$('retry').hidden=true;retryAt=stalledSince=0;lastVideoTime=-1;$('live').hidden=true;session++;clearTimeout(loop);stream?.getTracks().forEach(t=>t.stop());stream=null;$('vid').srcObject=null;reader=null;held='';misses=0;missingSince=0;if(keepPreview===true){$('vid').hidden=false;$('live').hidden=false;$('live').textContent='Restarting camera…';$('retry').hidden=false;return}$('vid').hidden=true;$('cameraText').textContent='Open camera';$('start').querySelector('svg').hidden=false}
function mode(v){stop();finger=v;$('stage').hidden=v;$('cam').className=v?'':'on';$('hid').className=v?'on':'';$('code').value='';message(v?'Pair as a keyboard. Focus the field and scan with Enter or Tab.':'Use the camera or enter a code below.');if(v)$('code').focus()}
$('cam').onclick=()=>mode(false);$('hid').onclick=()=>{unlockSound();mode(true)}
const video=$('vid'),frames=[document.createElement('canvas'),document.createElement('canvas')]

// Match the camera feed to the visible object-fit:cover area.
function visibleFrame(){
 const vw=video.videoWidth,vh=video.videoHeight
 const scale=Math.max(video.clientWidth/vw,video.clientHeight/vh)
 if(!scale||!Number.isFinite(scale))return [0,0,vw,vh]
 const w=Math.min(vw,Math.round(video.clientWidth/scale)),h=Math.min(vh,Math.round(video.clientHeight/scale))
 return [Math.floor((vw-w)/2),Math.floor((vh-h)/2),w,h]
}
let tileIndex=0
function legacyFrame(){
 const [ox,oy,w,h]=visibleFrame()
 if(!w||!h)return ''
 const size=Math.round(Math.min(w,h)*.72)
 let other=''
 const [cx,cy]=[[.5,.5],[.15,.15],[.85,.85],[.85,.15],[.15,.85],[.5,.15],[.5,.85],[.15,.5],[.85,.5]][tileIndex++%9]
 for(let [width,height,x,y] of [[size,size,.5,.5],[w,h,.5,.5],[size,size,cx,cy]]){
  const scale=Math.min(1,1080/Math.max(width,height))
  const frame=frames[width===size?0:1],ctx=frame.getContext('2d',{willReadFrequently:true})
  const fw=Math.round(width*scale),fh=Math.round(height*scale)
  if(frame.width!==fw)frame.width=fw
  if(frame.height!==fh)frame.height=fh
  ctx.drawImage(video,ox+Math.round(Math.max(0,Math.min(w-width,w*x-width/2))),oy+Math.round(Math.max(0,Math.min(h-height,h*y-height/2))),width,height,0,0,frame.width,frame.height)
  const source=new ZXing.HTMLCanvasElementLuminanceSource(frame)
  const bitmap=new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source))
  for(const decoder of (current()?[reader.dm,reader.qr]:[reader.dm,reader.qr,reader.any])){
   try{
    const value=decoder.decode(bitmap).getText().trim().toUpperCase()
    if(trackingIDs(value).length||rackName(value))return value
    if(!other)other=value
   }catch(error){if(error instanceof TypeError)console.warn('Decoder skipped a frame',error)}finally{decoder.reset()}
  }
 }
 return other
}
let wideWorker=null,wideDisabled=false,wideBusy=false,wideCancel=null
const wideCanvas=document.createElement('canvas')
function releaseWide(){
 wideCancel?.()
 wideWorker?.terminate()
 wideWorker=null
}
function warmReader(){
 if(wideWorker||wideDisabled||!window.Worker||!window.DecompressionStream)return
 try{
  const worker=wideWorker=new Worker('./missing-reader-v6.js?v=11')
  worker.onerror=()=>{if(worker===wideWorker){wideDisabled=true;releaseWide()}}
 }catch{wideDisabled=true}
}
function wideFrame(){
 if(!window.Worker||!window.DecompressionStream||wideDisabled)return Promise.resolve(null)
 if(wideBusy)return Promise.resolve([])
 return new Promise(resolve=>{
  let timer,finished=false
  const finish=value=>{
   if(finished)return
   finished=true;clearTimeout(timer);wideBusy=false;wideCancel=null
   resolve(value)
  }
  const fail=()=>{
   if(finished)return
   wideDisabled=true;finish(null);releaseWide()
  }
  try{
   wideBusy=true;wideCancel=()=>finish([])
   warmReader()
   wideWorker.onerror=fail
   wideWorker.onmessage=({data})=>Array.isArray(data.codes)?finish(data.codes):fail()
   const [ox,oy,sw,sh]=visibleFrame()
   const scale=Math.min(1,1600/Math.max(sw,sh))
   const w=Math.round(sw*scale),h=Math.round(sh*scale)
   if(wideCanvas.width!==w)wideCanvas.width=w
   if(wideCanvas.height!==h)wideCanvas.height=h
   const c=wideCanvas.getContext('2d',{willReadFrequently:true})
   c.drawImage(video,ox,oy,sw,sh,0,0,w,h)
   const image=c.getImageData(0,0,w,h)
   timer=setTimeout(fail,4500)
   wideWorker.postMessage({image,bag:!current()},[image.data.buffer])
  }catch{fail()}
 })
}
function pickLabel(codes){
 const tracking=[...new Set(codes.flatMap(trackingIDs))]
 const locations=[...new Set(codes.map(rackName).filter(Boolean))]
 if(tracking.length>1||locations.length>1||tracking.length&&locations.length&&locations[0]!==d.active)return null
 return tracking[0]||locations[0]||''
}
function scheduleScan(s,ms){
 clearTimeout(loop)
 loop=setTimeout(()=>poll(s),ms)
}
async function poll(s){
 if(s!==session||!reader||!stream)return
 const started=performance.now()
 let idle=0
 try{
  if(document.hidden||cameraTools.paused||checking||$('hit').open){idle=150;stalledSince=0;return}
  const now=Date.now()
  if(video.paused||video.readyState<2||video.currentTime===lastVideoTime){
   idle=video.paused?100:10
   if(!stalledSince)stalledSince=now
   if(video.paused&&now>=retryAt){retryAt=now+1200;playAgain(s)}
   if(now-stalledSince>3400){
    $('live').textContent='Camera interrupted · Tap Restart camera'
    if(restarts<1){restarts++;restartCamera(true)}
   }
   return
  }
  stalledSince=0;lastVideoTime=video.currentTime;restarts=0
  const activeBag=d.active
  const result=await wideFrame()
  if(s!==session||cameraTools.paused||checking||document.hidden||$('hit').open||d.active!==activeBag)return
  if(result?.some(x=>/^[A-F0-9-]{36}$/.test(x))&&!rackCodes.size)await shelvesReady
  if(s!==session)return
  let v=result===null?pickLabel([legacyFrame()]):pickLabel(result)
  if(v===null){if(cameraRed)clearRed();$('live').textContent='Show one rack or package at a time';held='';return}
  // Keep the current label through brief gaps to prevent duplicate scans.
  if(!v){
   if(!misses)missingSince=performance.now()
   misses++
   // Keep the red alert through short gaps even with faster frame sampling.
   if(misses>=3&&performance.now()-missingSince>=210){
    held=''
    if(cameraRed)clearRed()
    if(missingSince){$('live').textContent='Scanning · Ready for next package';missingSince=0}
   }
   if(misses===30)$('live').textContent='No code yet · Show one complete label'
   return
  }
  misses=0;missingSince=0
  if(v===held)return
  held=v
  await scan(v,true)
 }catch(e){message('Scan interrupted. Move the code into view and try again.')}
 finally{
  if(s===session){
   // Time spent decoding and checking the list counts toward this interval.
   const interval=wideWorker?33:90
   scheduleScan(s,idle||Math.max(wideWorker?5:25,interval-(performance.now()-started)))
  }
 }
}
function playAgain(s){
 video.play().catch(()=>{if(s===session)$('live').textContent='Tap camera preview to resume'})
}
function resumeCamera(){
 if(!reader||!stream||wideBusy)return
 let s=session
 stalledSince=0;if(video.paused)playAgain(s)
 scheduleScan(s,0)
}
function restartCamera(auto=false){
 if(!auto)restarts=0
 stop(true)
 $('start').onclick()
}
$('retry').onclick=()=>restartCamera()
$('start').onclick=async()=>{
 if(reader){stop();message('Camera stopped.');return}
 unlockSound();let s=++session
 try{
  reader={qr:new ZXing.QRCodeReader(),dm:new ZXing.DataMatrixReader(),any:new ZXing.MultiFormatReader()}
  $('cameraText').textContent='Stop camera';$('start').querySelector('svg').hidden=true
  warmReader()
  let media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1600},height:{ideal:900}},audio:false})
  if(s!==session){media.getTracks().forEach(t=>t.stop());return}
  stream=media;$('retry').hidden=false;video.hidden=false;video.srcObject=media;video.muted=true
  media.getVideoTracks()[0].onended=()=>{if(s!==session)return
   if(!document.hidden&&!restarts){restarts++;restartCamera(true)}
   else{stop();message('Camera disconnected. Tap Open camera to reconnect.')}
  }
  await video.play()
  if(s!==session)return
  const track=media.getVideoTracks()[0]
  cameraTools.start(track)
  $('live').hidden=false;$('live').textContent='Scanning · QR and Data Matrix'
  message('Show the whole code anywhere in view. Checking the active list.')
  resumeCamera()
 }catch(e){if(s===session){stop();message('Camera unavailable. Allow camera access or use the scanner field.')}}
}
video.onclick=resumeCamera;video.onplaying=()=>{stalledSince=0}

window.onpagehide=()=>{stop();supervisorRoute()};document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumeCamera()});mode(false);render()


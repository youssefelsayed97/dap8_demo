const $=id=>document.getElementById(id)
const empty=()=>({bags:[],active:null,found:{},loose:[]})
let d=empty(),finger=false,reader,session=0,pending='',audio
const endpoint='https://umsfagilzqldwlzczswz.supabase.co',publicKey='sb_publishable_mYh67QTWUkeQyI2wmpKqRA_mYhBtqFW'
let ids=[],counts={batch:0,revision:-1,total:0,found:0},online=false,checking=false,saving=false,adminKey='',editRevision=-1,queryId=0,searchTimer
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
 if(row.revision<counts.revision)return
 const changed=counts.revision!==row.revision||!online
 const replaced=row.batch!==counts.batch
 counts={total:row.total,found:row.found,batch:row.batch,revision:row.revision};online=true
 if(replaced){
  clearRed();held='';pending='';$('hit').close();$('stage').classList.remove('matched')
  d=empty();$('code').value=''
  if(!row.total)stop()
  message(row.total?'New list ready. Scan a package.':'Waiting for supervisor to publish a list.')
 }
 if(changed){render();if(unlocked)preview();trackingViews.forEach(refresh=>refresh())}
}
let syncing=false
async function sync(){
 if(syncing)return
 syncing=true
 try{updateCounts(await api('status'))}catch{online=false;render()}finally{syncing=false}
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

const current=()=>d.bags.find(b=>b.id===d.active)
function message(t,good=false){$('msg').textContent=t;$('msg').className=good?'good':''}
function results(){
 const q=$('lookup').value.trim().toUpperCase(),box=$('results'),request=++queryId
 clearTimeout(searchTimer)
 if(!q){box.textContent='Search by full tracking ID or last four digits.';return}
 if(!/^AT\d+$/.test(q)&&!/^\d{4}$/.test(q)){box.textContent='Enter an AT number or the last four digits.';return}
 box.textContent='Checking…'
 searchTimer=setTimeout(async()=>{
  try{
   const data=await api('lookup',{token:q.startsWith('AT')?await lookupToken(q):q})
   if(request!==queryId)return
   box.textContent=!data.matches?'Not on missing list':data.matches===1?(data.confirmed?'Already Found':'Still Missing'):data.matches+' matches · '+(data.matches-data.confirmed)+' still missing. Scan the full ID.'
  }catch{if(request===queryId)box.textContent='Could not check. Try again.'}
 },300)
}
function render(){
 $('note').textContent='Shared list · Package and bag scan totals are for this device only.'
 $('connection').textContent=!online?(counts.revision<0?'Connecting to the shared list…':'Disconnected · Showing last known counts'):(counts.total?(counts.total-counts.found)+' missing · '+counts.found+' found':'0 missing · Waiting for supervisor')
 for(const k of ['start','code','hid'])$(k).disabled=!counts.total
 $('entry').querySelector('button').disabled=!counts.total
 let b=current(),f=counts.found,n=new Set([...d.loose,...d.bags.flatMap(x=>x.items)]).size

$('stats').innerHTML=['Total IDs','Found','Remaining','Packages Scanned','Bags Scanned'].map((l,i)=>'<div><small>'+l+'</small><b>'+[counts.total,f,counts.total-f,n,d.bags.length][i]+'</b></div>').join('')
$('title').textContent=b?'Scan Packages':'Scan Bag or Package'
$('state').textContent=!counts.total?'Waiting':b?'In Progress':'Ready';$('state').className=b?'tag':'tag ok'
$('bag').textContent=b?b.id+' · '+b.items.length+' scanned':'Scan a bag first to record its location, or check a package directly.'

$('actions').hidden=!b
$('code').placeholder=b?'Full AT tracking ID':'Bag ID or full AT number'
$('history').replaceChildren()
for(let x of [...d.bags].reverse()){
let r=document.createElement('div');r.className='line';r.innerHTML='<div><b></b><br><small>'+x.items.length+' scanned · '+(x.done?'Checked':'In Progress')+'</small></div>'
r.querySelector('b').textContent=x.id
if(!b){let btn=document.createElement('button');btn.className='light';btn.textContent=x.done?'Scan again':'Resume';btn.onclick=()=>scan(x.id);r.append(btn)}
$('history').append(r)}
if(!d.bags.length)$('history').innerHTML='<p style="margin-top:10px"><small>Scanned bags will appear here.</small></p>'
results()
}
function sound(){
 try{
  if(!audio||audio.state==='closed')audio=new (window.AudioContext||window.webkitAudioContext)()
  if(audio.state!=='running')audio.resume().catch(()=>{})
  return audio
 }catch{}
}
function buzzNoMatch(){
 try{
  const ctx=sound()
  if(!ctx)return
  const t=ctx.currentTime,osc=ctx.createOscillator(),volume=ctx.createGain()
  osc.type='triangle'
  osc.frequency.setValueAtTime(420,t)
  osc.frequency.setValueAtTime(260,t+.105)
  const gain=volume.gain
  gain.setValueAtTime(0,t)
  for(const start of [t,t+.105]){
   gain.linearRampToValueAtTime(.23,start+.006)
   gain.setValueAtTime(.23,start+.065)
   gain.linearRampToValueAtTime(0,start+.09)
  }
  osc.connect(volume);volume.connect(ctx.destination)
  osc.onended=()=>{osc.disconnect();volume.disconnect()}
  osc.start(t);osc.stop(t+.2)
 }catch{}
}
let redTimer,cameraRed=false
function clearRed(){
 clearTimeout(redTimer)
 redTimer=null
 cameraRed=false
 $('stage').classList.remove('miss')
 $('msg').classList.remove('miss')
}
function noMatch(id,old,fromCamera){
 buzzNoMatch()
 message('Not on missing list · '+id+(old?' · Scanned in '+old.id:''))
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
if(!b&&!matches.length){
if(/^AT(?:$|[^A-Z])/.test(id))return message('Scan the full AT number, including its digits.')
if(/^\d{4}$/.test(id))return message('Only four digits read. Scan the full AT label or use Check Item Status.')
if(/^STG.*_\d+_V$/.test(id)||/^https?:/i.test(id))return message('Wrong label. Aim at the square beside the AT number.')
if(!/^[A-Z0-9][A-Z0-9 ._:/-]{1,63}$/.test(id))return message('Scan a valid bag ID first.')
let x=d.bags.find(y=>y.id===id)
if(x?.done)return message('Already Checked · '+id)
if(!x)d.bags.push({id,items:[],done:false})
d.active=id;message(x?'Resumed · Scan the next package.':'Bag opened · Keep the full tracking label in view.',true)
}else{
if(matches?.length!==1)return message('Show one tracking code beginning with AT followed by digits.')
id=matches[0]
checking=true
const before=counts.batch
let status
try{
 message('Checking '+id+'…')
 status=await api('lookup',{token:await lookupToken(id)})
 updateCounts(status)
 if(before!==counts.batch||d.active!==(b?.id||null)||status.batch!==counts.batch||status.revision<counts.revision){held='';return message('List changed. Please rescan.')}
}catch{held='';return message('No result. Check the connection and rescan.')}
finally{checking=false}
showTracking(id,status.confirmed?'known':status.matches?'found':'absent')
if(status.confirmed)return message('Already Found · '+id)
let old=d.bags.find(x=>x.items.includes(id))
if(!old){let items=b?b.items:d.loose;if(!items.includes(id))items.push(id)}
if(status.matches){
message('Missing Item Found · '+id,true);pending=id;$('info').textContent=id+(b?' · Bag '+b.id:' · No bag selected');$('hit').showModal();announceMatch()
try{let a=sound(),o=a.createOscillator(),g=a.createGain();o.connect(g);g.connect(a.destination);g.gain.value=.14;o.frequency.value=880;o.frequency.setValueAtTime(1250,a.currentTime+.14);o.start();o.stop(a.currentTime+.34)}catch{}
}else noMatch(id,old,fromCamera)
}render()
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
$('entry').onsubmit=e=>{e.preventDefault();scan($('code').value)}
$('code').onkeydown=e=>{if(e.key==='Tab'&&finger&&e.target.value){e.preventDefault();scan(e.target.value)}}
$('lookup').oninput=results;$('all').onclick=()=>{$('lookup').value='';results()}
let loop,stream,held='',misses=0,missingSince=0
let retryAt=0,stalledSince=0,lastVideoTime=-1,restarts=0
function stop(keepPreview=false){cameraTools.stop();wideDisabled=false;releaseWide();clearRed();$('retry').hidden=true;retryAt=stalledSince=0;lastVideoTime=-1;$('live').hidden=true;session++;clearTimeout(loop);stream?.getTracks().forEach(t=>t.stop());stream=null;$('vid').srcObject=null;reader=null;held='';misses=0;missingSince=0;if(keepPreview===true){$('vid').hidden=false;$('live').hidden=false;$('live').textContent='Restarting camera…';$('retry').hidden=false;return}$('vid').hidden=true;$('cameraText').textContent='Open camera';$('start').querySelector('svg').hidden=false}
function leave(done){if(!done)stop();else clearRed();current().done=done;message(d.active+(done?' · Checked':' · Paused'),true);d.active=null;$('code').value='';render();if(finger)$('code').focus()}
$('pause').onclick=()=>leave(false);$('finish').onclick=()=>leave(true)
function mode(v){stop();finger=v;$('stage').hidden=v;$('cam').className=v?'':'on';$('hid').className=v?'on':'';$('code').value='';message(v?'Pair as a keyboard. Focus the field and scan with Enter or Tab.':'Use the camera or enter a code below.');if(v)$('code').focus()}
$('cam').onclick=()=>mode(false);$('hid').onclick=()=>{sound();mode(true)}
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
    if(trackingIDs(value).length)return value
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
 if(tracking.length>1)return null
 if(tracking.length)return tracking[0]
 return codes.find(v=>!/^STG.*_\d+_V$/.test(v))||codes[0]||''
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
  let v=result===null?legacyFrame():pickLabel(result)
  if(v===null){if(cameraRed)clearRed();$('live').textContent='Multiple packages · Show one tracking label at a time';held='';return}
  // Keep the current label through brief gaps to prevent duplicate scans.
  if(!v || (held && trackingIDs(held).length && !trackingIDs(v).length && (current() || /^STG.*_\d+_V$/.test(v)))){
   if(!misses)missingSince=performance.now()
   misses++
   // Keep the red alert through short gaps even with faster frame sampling.
   if(misses>=3&&performance.now()-missingSince>=210){
    held=''
    if(cameraRed)clearRed()
    if(missingSince){$('live').textContent='Scanning · Ready for next package';missingSince=0}
   }
   if(misses===30)$('live').textContent='No code yet · Try Read AT for a damaged label'
   return
  }
  if(!trackingIDs(v).length&&((current()&&redTimer)||/^STG.*_\d+_V$/.test(v))){
   if(!redTimer)$('live').textContent='Side label · Aim at the code beside AT'
   return
  }
  misses=0;missingSince=0
  if(v===held)return
  if(!trackingIDs(v).length)$('live').textContent='Code read · Move to the next label'
  held=v
  if(current()&&!trackingIDs(v).length){clearRed();message('Code read, but no tracking ID. Aim at the square beside the AT number.');return}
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
$('lookup').onblur=resumeCamera
$('start').onclick=async()=>{
 if(reader){stop();message('Camera stopped.');return}
 sound();let s=++session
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
$('reset').onclick=()=>{if(confirm('Clear only your local scan history? Shared results will stay unchanged.')){stop();d=empty();$('lookup').value='';mode(false);render()}}
video.onclick=resumeCamera;video.onplaying=()=>{stalledSince=0}

window.onpagehide=()=>{stop();supervisorRoute()};document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumeCamera()});mode(false);render()

